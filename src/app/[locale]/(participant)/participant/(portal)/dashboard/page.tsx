import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getParticipantSession } from "@/lib/auth/participant-session";
import { db } from "@/lib/db";
import { SurveyBanner } from "@/components/survey/PortalSurveyList";
import { portalSurveys } from "@/lib/survey/respond";
import { isRestricted, participantEntryKeys } from "@/lib/portalAccess";
import { DashboardClient } from "@/components/participant/DashboardClient";
import type { SlotScheduleConfig } from "@/lib/walkin-slots";
import { matchingTargetGroups } from "@/lib/targetGroupMatch";
import {
  quizzlyConfigured, quizzlyTokenStatuses, resolveQuizzlyAssignment,
  type QuizzlyQuizAssignment, type QuizzlyTokenLifecycle,
} from "@/lib/asiaspark-quizzly";
import { fc1 } from "@/lib/eptim-fc1";
import { droneArena } from "@/lib/eptim-drone";
import { arenaChallengeViews, type ArenaClient } from "@/lib/arena-client";
import { eptimEdu, eptimEduConfigured } from "@/lib/eptimedu";
import { parseVibeBlocksToken } from "@/lib/vibeblocks";
import { gameLabel } from "@/lib/game-provider";
import { readTeamMembers, registrationHasIc, submissionHasIc } from "@/lib/walkin-team";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const session = await getParticipantSession();
  if (!session) redirect("/participant/sign-in");

  const participant = await db.participant.findUnique({
    where: { id: session.participantId },
    select: {
      id: true,
      name: true,
      gender: true,
      eduLevel: true,
      classGrade: true,
      ppki: true,
      age: true,
      ic: true,
      contingent: { select: { name: true, shortName: true } },
      quizzlyAccess: { select: { personalId: true } },
      fc1Access:     { select: { fc1UserId: true } },
    },
  });
  if (!participant) redirect("/participant/sign-in");

  // Teams: take 4 to detect if there are more than 3. TEAM competitions only —
  // individual entries (Asia Spark, FC-1) are one-person teams in the data
  // model and already have their own sections below.
  const teamMemberships = await db.teamMember.findMany({
    where: { participantId: session.participantId, team: { competition: { participationType: "TEAM" } } },
    take: 4,
    orderBy: { createdAt: "desc" },
    select: {
      team: {
        select: {
          id: true,
          name: true,
          status: true,
          competition: { select: { id: true, code: true, name: true } },
          contingent:  { select: { name: true, shortName: true } },
        },
      },
    },
  });

  const totalTeams = await db.teamMember.count({
    where: { participantId: session.participantId, team: { competition: { participationType: "TEAM" } } },
  });

  const targetGroupFilter = {
    schoolLevel: participant.eduLevel,
    ...(participant.ppki ? {} : { ppki: false }),
  };

  // Eligible competitions: first 6
  const competitions = await db.competition.findMany({
    where: {
      targetGroups: { some: { targetGroup: targetGroupFilter } },
    },
    select: {
      id: true,
      code: true,
      name: true,
      participationType: true,
      theme: { select: { name: true, color: true } },
    },
    orderBy: { code: "asc" },
    take: 6,
  });

  const totalCompetitions = await db.competition.count({
    where: {
      targetGroups: { some: { targetGroup: targetGroupFilter } },
    },
  });

  // Enrolled competition IDs
  const memberships = await db.teamMember.findMany({
    where: { participantId: session.participantId },
    select: { team: { select: { competitionId: true } } },
  });
  const enrolledIds = new Set(memberships.map((m) => m.team.competitionId));

  // Walk-in competitions published to portal, matching target group
  const walkInLinks = await db.eventWalkInCompetition.findMany({
    where: {
      publishToPortal: true,
      event: { status: { in: ["PUBLISHED", "ACTIVE"] } },
      // Eligible by target group; a competition with no target groups is open
      // to everyone (as in checkTeamPeople and the public borang).
      competition: {
        OR: [
          { targetGroups: { some: { targetGroup: targetGroupFilter } } },
          { targetGroups: { none: {} } },
        ],
      },
    },
    select: {
      id: true,
      maxSlots: true,
      useViblockarena: true,
      useVibeblocks: true,
      vibeBlocksProvider: true,
      walkInSlotSchedule: true,
      _count: { select: { registrations: true } },
      event: {
        select: {
          id: true,
          name: true,
          slug: true,
          venue: true,
          startDate: true,
          endDate: true,
        },
      },
      competition: {
        select: { id: true, code: true, name: true, participationType: true, minTeamSize: true, maxTeamSize: true },
      },
    },
    orderBy: [{ event: { startDate: "asc" } }, { competition: { code: "asc" } }],
  });

  // ── Asia Spark Quizzly ──────────────────────────────────────────────────
  // Event-competitions whose competition is Quizzly-integrated and which have a
  // session configured. Eligibility is the precise target-group rule (class
  // grade / age range), not just the school-level filter used above, because the
  // quiz a participant sits is chosen by exactly that.
  // Bengkel MT (EptimEdu) course of an event-competition: the event's own course
  // first, then the competition-level one — the order the team flow uses.
  // Enrolment status is filled in once all sections are built (see below).
  const courseOf = (ec: {
    eptimEduCourseId: string | null; eptimEduCourseTitle: string | null;
    competition: { eptimEduCourseId: string | null; eptimEduCourseTitle: string | null };
  }) => {
    const id = ec.eptimEduCourseId ?? ec.competition.eptimEduCourseId;
    if (!id) return null;
    const title = (ec.eptimEduCourseId ? ec.eptimEduCourseTitle : ec.competition.eptimEduCourseTitle) ?? "Kursus Bengkel MT";
    return { id, title, enrolled: false };
  };

  // Restricted competitions (EventCompetition.portalAccess) show only to
  // participants already entered in them; public ones to every eligible one.
  const entryKeys = await participantEntryKeys(session.participantId);
  // Individual arena cards are individual by construction.
  const portalVisible = (ec: { portalAccess: string; event: { id: string }; competition: { id: string; participationType?: string } }) =>
    !isRestricted(ec.portalAccess, ec.competition.participationType ?? "INDIVIDUAL")
    || entryKeys.has(`${ec.event.id}:${ec.competition.id}`);

  const quizzlyLinks = await db.eventCompetition.findMany({
    where: {
      parentId: null,
      quizzlySessionId: { not: null },
      competition: { thirdPartyIntegration: "asiaspark-quizzly" },
      event: { status: { in: ["PUBLISHED", "ACTIVE"] } },
    },
    select: {
      id: true,
      quizzlySessionTitle: true,
      portalAccess: true,
      quizzlyAssignBy: true,
      quizzlyQuizMap: true,
      eptimEduCourseId: true, eptimEduCourseTitle: true,
      event: { select: { id: true, name: true, slug: true, startDate: true, endDate: true, allowMultipleParticipation: true } },
      competition: {
        select: {
          id: true, code: true, name: true, participationType: true,
          eptimEduCourseId: true, eptimEduCourseTitle: true,
          theme: { select: { name: true, color: true } },
          targetGroups: {
            select: {
              targetGroup: {
                select: { id: true, name: true, schoolLevel: true, ppki: true, classGrades: true, minAge: true, maxAge: true },
              },
            },
          },
        },
      },
    },
    orderBy: [{ event: { startDate: "asc" } }, { competition: { code: "asc" } }],
  });

  const quizzlyTokens = await db.participantQuizzlyToken.findMany({
    where:  { participantId: session.participantId },
    select: { eventCompetitionId: true, tokenId: true, token: true, startUrl: true, quizTitle: true, expiresAt: true },
  });
  const tokenByEc = new Map(quizzlyTokens.map((t) => [t.eventCompetitionId, t]));

  // Token state comes from Quizzly, not from the expiry stored at issue time:
  // admins extend, revoke and regenerate codes, so the stored value goes stale
  // in both directions. One batch call covers all of this participant's tokens.
  // A failed check leaves tokens shown as stored (state null) rather than
  // offering a replacement we could not verify.
  const lifecycle: Map<string, QuizzlyTokenLifecycle> = quizzlyTokens.length > 0 && quizzlyConfigured()
    ? await quizzlyTokenStatuses(quizzlyTokens.map((t) => t.tokenId)).catch((e: unknown) => {
        console.error("[quizzly] token status check failed on dashboard:", (e as Error).message);
        return new Map();
      })
    : new Map();

  // ── Individual arena competitions (Eptim FC-1, individual Eptim Drone) ────
  // Individual competitions of the integration on open events, with challenges
  // picked by the organizer (Events → Pertandingan), filtered by the same
  // precise target-group rule as above. The participant may register any or
  // all of the picked challenges; per-challenge state (completed, attempts,
  // valid launch link) comes from the partner once they have a player.
  type ArenaChallengeRef = { id: string; name: string; challenge_mode: string; status: string };
  async function individualArenaCards(
    integration: "eptim-fc1" | "eptim-drone",
    client: ArenaClient,
    userid: string | null,
    registrations: { eventCompetitionId: string; challengeId: string; launchCode: string | null; launchUrl: string | null }[],
  ) {
    const links = await db.eventCompetition.findMany({
      where: {
        parentId: null,
        competition: { thirdPartyIntegration: integration, participationType: "INDIVIDUAL" },
        event: { status: { in: ["PUBLISHED", "ACTIVE"] } },
      },
      select: {
        id: true, fc1Challenges: true, droneChallenges: true, portalAccess: true,
        eptimEduCourseId: true, eptimEduCourseTitle: true,
        event: { select: { id: true, name: true, slug: true, startDate: true, endDate: true, allowMultipleParticipation: true } },
        competition: {
          select: {
            id: true, code: true, name: true,
            eptimEduCourseId: true, eptimEduCourseTitle: true,
            targetGroups: {
              select: {
                targetGroup: {
                  select: { id: true, name: true, schoolLevel: true, ppki: true, classGrades: true, minAge: true, maxAge: true },
                },
              },
            },
          },
        },
      },
      orderBy: [{ event: { startDate: "asc" } }, { competition: { code: "asc" } }],
    });
    const cards = await Promise.all(links.map(async (ec) => {
      const picks = integration === "eptim-fc1" ? ec.fc1Challenges : ec.droneChallenges;
      const challenges = (picks as ArenaChallengeRef[] | null) ?? [];
      if (challenges.length === 0) return null;
      if (!portalVisible(ec)) return null;
      const matched = matchingTargetGroups(participant!, ec.competition.targetGroups.map((t) => t.targetGroup));
      if (matched.length === 0) return null;
      const regs = new Map(registrations.filter((r) => r.eventCompetitionId === ec.id).map((r) => [r.challengeId, r]));
      return {
        id:              ec.id,
        targetGroupName: matched[0].name,
        event: {
          id:        ec.event.id,
          name:      ec.event.name,
          slug:      ec.event.slug,
          startDate: ec.event.startDate?.toISOString() ?? null,
          endDate:   ec.event.endDate?.toISOString()   ?? null,
          allowMultipleParticipation: ec.event.allowMultipleParticipation,
        },
        competition: { id: ec.competition.id, code: ec.competition.code, name: ec.competition.name },
        course: courseOf(ec),
        challenges: await arenaChallengeViews(client, userid, challenges, regs),
      };
    }));
    return { links, cards: cards.filter((c) => c !== null) };
  }

  const regSelect = { eventCompetitionId: true, challengeId: true, launchCode: true, launchUrl: true } as const;
  const [fc1Registrations, droneRegistrations, droneAccess] = await Promise.all([
    db.participantFc1Challenge.findMany({ where: { participantId: session.participantId }, select: regSelect }),
    db.participantDroneChallenge.findMany({ where: { participantId: session.participantId }, select: regSelect }),
    db.droneAccess.findUnique({ where: { participantId: session.participantId }, select: { droneUserId: true } }),
  ]);
  const [fc1Individual, droneIndividual] = await Promise.all([
    individualArenaCards("eptim-fc1", fc1, participant.fc1Access?.fc1UserId ?? null, fc1Registrations),
    individualArenaCards("eptim-drone", droneArena, droneAccess?.droneUserId ?? null, droneRegistrations),
  ]);
  const fc1Links  = fc1Individual.links;
  const fc1Data   = fc1Individual.cards;
  const droneIndividualData = droneIndividual.cards;

  // ── Eptim Drone (team) ───────────────────────────────────────────────────
  // Same flow as FC-1, but Drone competitions are team competitions and the
  // Drone player is the team account: one card per (team, event-competition)
  // the participant's team is entered in, for open events where the organizer
  // picked Drone challenges. Team members share the registration and the link.
  const droneMemberships = await db.teamMember.findMany({
    where: {
      participantId: session.participantId,
      // TEAM competitions only: individual Drone entries are one-person teams in
      // the data model, and they have their own section (individual Drone).
      team: { competition: { thirdPartyIntegration: "eptim-drone", participationType: "TEAM" } },
    },
    select: {
      team: {
        select: {
          id: true, name: true, competitionId: true,
          droneAccess: { select: { droneUserId: true } },
          competition: { select: { id: true, code: true, name: true } },
          teamEvents: {
            where:  { event: { status: { in: ["PUBLISHED", "ACTIVE"] } } },
            select: {
              event: {
                select: {
                  id: true, name: true, startDate: true, endDate: true,
                  eventCompetitions: { where: { parentId: null }, select: { id: true, competitionId: true, droneChallenges: true } },
                },
              },
            },
          },
          droneChallenges: { select: { eventCompetitionId: true, challengeId: true, launchCode: true, launchUrl: true } },
        },
      },
    },
  });
  const droneData = (await Promise.all(droneMemberships.flatMap(({ team }) =>
    team.teamEvents.flatMap(({ event }) => {
      const ec = event.eventCompetitions.find((e) => e.competitionId === team.competitionId);
      const challenges = (ec?.droneChallenges as ArenaChallengeRef[] | null) ?? [];
      if (!ec || challenges.length === 0) return [];
      const regs = new Map(team.droneChallenges.filter((r) => r.eventCompetitionId === ec.id).map((r) => [r.challengeId, r]));
      return [(async () => ({
        id:          `${team.id}:${ec.id}`,
        teamId:      team.id,
        teamName:    team.name,
        eventCompetitionId: ec.id,
        event: {
          id: event.id, name: event.name,
          startDate: event.startDate?.toISOString() ?? null,
          endDate:   event.endDate?.toISOString()   ?? null,
        },
        competition: team.competition,
        challenges: await arenaChallengeViews(droneArena, team.droneAccess?.droneUserId ?? null, challenges, regs),
      }))()];
    }),
  )));

  // Competitions the participant is already entered in, per event shown in the
  // Quizzly or FC-1 sections — including entries made by a manager, not just
  // ones created here — so the "Penyertaan Tunggal Sahaja" lock reflects the
  // same facts the server enforces, across both integrations.
  const entryEventIds = [...new Set([...quizzlyLinks, ...fc1Links, ...droneIndividual.links].map((ec) => ec.event.id))];
  const entries = entryEventIds.length === 0 ? [] : await db.teamMember.findMany({
    where: {
      participantId: session.participantId,
      team: { teamEvents: { some: { eventId: { in: entryEventIds } } } },
    },
    select: {
      team: {
        select: {
          competition: { select: { id: true, code: true, name: true } },
          teamEvents:  { where: { eventId: { in: entryEventIds } }, select: { eventId: true } },
        },
      },
    },
  });
  // Competitions exempt from "Penyertaan Tunggal Sahaja" (soloExempt): they
  // neither lock nor are locked by the participant's other entries.
  const soloExempt = entryEventIds.length === 0 ? [] : (await db.eventCompetition.findMany({
    where:  { eventId: { in: entryEventIds }, parentId: null, soloExempt: true },
    select: { eventId: true, competitionId: true },
  })).map((r) => `${r.eventId}:${r.competitionId}`);
  const eventEntries: Record<string, { competitionId: string; label: string }[]> = {};
  for (const e of entries) {
    for (const te of e.team.teamEvents) {
      (eventEntries[te.eventId] ??= []).push({
        competitionId: e.team.competition.id,
        label:         `${e.team.competition.code} ${e.team.competition.name}`,
      });
    }
  }

  const quizzlyData = quizzlyLinks.flatMap((ec) => {
    if (!portalVisible(ec)) return [];
    const groups  = ec.competition.targetGroups.map((tg) => tg.targetGroup);
    const matched = matchingTargetGroups(participant, groups);
    if (matched.length === 0) return [];

    const map = (ec.quizzlyQuizMap as QuizzlyQuizAssignment[] | null) ?? [];
    const assignment = resolveQuizzlyAssignment(map, ec.quizzlyAssignBy, matched, participant.classGrade);

    const issued = tokenByEc.get(ec.id);

    return [{
      id:              ec.id,
      sessionTitle:    ec.quizzlySessionTitle,
      assignBy:        ec.quizzlyAssignBy,
      targetGroupName: matched[0].name,
      quiz:            assignment ? { id: assignment.quizId, title: assignment.quizTitle, grade: assignment.grade } : null,
      token: issued
        ? (() => {
            const live = lifecycle.get(issued.tokenId);
            return {
              token:     issued.token,
              startUrl:  issued.startUrl,
              quizTitle: issued.quizTitle,
              expiresAt: live?.expires_at ?? issued.expiresAt?.toISOString() ?? null,
              state:     live?.status ?? null,
              expiredUnused: live?.expired_unused === true,
            };
          })()
        : null,
      event: {
        id:        ec.event.id,
        name:      ec.event.name,
        slug:      ec.event.slug,
        startDate: ec.event.startDate?.toISOString() ?? null,
        endDate:   ec.event.endDate?.toISOString()   ?? null,
        allowMultipleParticipation: ec.event.allowMultipleParticipation,
      },
      competition: { id: ec.competition.id, code: ec.competition.code, name: ec.competition.name, theme: ec.competition.theme },
      // Course buttons are for individual competitions only; team competitions
      // enrol the team account from the Pasukan page.
      course: ec.competition.participationType === "INDIVIDUAL" ? courseOf(ec) : null,
    }];
  });

  // ── Bengkel MT courses of the individual competitions above ──────────────
  // One EptimEdu round trip for the participant's enrolments (by IC) and the
  // published-course list; unpublished courses are hidden, as on the Bengkel
  // page. If EptimEdu can't be reached, courses still show as "Daftar kursus".
  const courseHolders = [...quizzlyData, ...fc1Data, ...droneIndividualData].filter((x) => x.course);
  if (courseHolders.length > 0 && eptimEduConfigured()) {
    const ic = participant.ic?.replace(/\D/g, "") ?? "";
    const [published, enrolments] = await Promise.all([
      eptimEdu.courses().then((r: { courses?: { id: string; status: string }[] }) =>
        new Set((r?.courses ?? []).filter((c) => c.status === "published").map((c) => c.id))).catch(() => null),
      ic
        ? eptimEdu.getUserEnrolments(ic).then((r: { enrolments?: { courseId: string }[] }) =>
            new Set((r?.enrolments ?? []).map((e) => e.courseId))).catch(() => new Set<string>())
        : Promise.resolve(new Set<string>()),
    ]);
    for (const h of courseHolders) {
      if (published && !published.has(h.course!.id)) h.course = null;
      else h.course!.enrolled = enrolments.has(h.course!.id);
    }
  }

  // Existing walk-in registrations: the participant's own, or a team
  // registration they are a member of (one registration per team, anchored on
  // one member). Plus team entries still waiting for the organizer's
  // verification that list this participant's IC.
  const selfIc = participant.ic?.replace(/[\s-]/g, "") ?? "";
  const [existingRegs, pendingTeamSubs] = await Promise.all([
    db.walkInRegistration.findMany({
      where: {
        status: { in: ["PENDING", "CONFIRMED"] },
        OR: [
          { participantId: session.participantId },
          { team: { members: { some: { participantId: session.participantId } } } },
          ...(selfIc ? [registrationHasIc(selfIc)] : []),
        ],
      },
      select: {
        id: true, walkInCompetitionId: true, status: true, viblockToken: true, slotDate: true, sessionNumber: true, slotNumber: true,
        team: { select: { name: true, members: { select: { participant: { select: { name: true } } } } } },
      },
    }),
    selfIc
      ? db.walkInFormSubmission.findMany({
          where: { ...submissionHasIc(selfIc), status: "PENDING", teamName: { not: null } },
          select: { id: true, walkInCompetitionId: true, slotDate: true, sessionNumber: true, slotNumber: true, teamName: true, teamMembers: true },
        })
      : Promise.resolve([]),
  ]);

  // Serialize
  const teamsData = teamMemberships.map((m) => ({
    team: {
      id:          m.team.id,
      name:        m.team.name,
      status:      m.team.status,
      competition: m.team.competition,
      contingent:  m.team.contingent,
    },
  }));

  const competitionsData = competitions.map((c) => ({
    id:                c.id,
    code:              c.code,
    name:              c.name,
    participationType: c.participationType,
    theme:             c.theme,
    enrolled:          enrolledIds.has(c.id),
  }));

  const walkInData = walkInLinks.map((wic) => ({
    id:              wic.id,
    maxSlots:        wic.maxSlots,
    useViblockarena: wic.useViblockarena,
    useVibeblocks:   wic.useVibeblocks,
    gameName:        gameLabel(wic.vibeBlocksProvider),
    walkInSlotSchedule: (wic.walkInSlotSchedule ?? null) as SlotScheduleConfig | null,
    registrations:   wic._count.registrations,
    event: {
      id:        wic.event.id,
      name:      wic.event.name,
      slug:      wic.event.slug,
      venue:     wic.event.venue,
      startDate: wic.event.startDate?.toISOString() ?? null,
      endDate:   wic.event.endDate?.toISOString()   ?? null,
    },
    competition: wic.competition,
  }));

  type RegView = {
    id: string; status: string; viblockToken: string | null; vibeBlocksToken: string | null;
    slotDate: string; sessionNumber: number | null; slotNumber: number | null;
    team: { name: string; members: string[] } | null;
  };
  const existingRegistrations: Record<string, RegView> = {};
  // Pending team entries first, so a registration for the same competition wins.
  for (const s of pendingTeamSubs) {
    existingRegistrations[s.walkInCompetitionId] = {
      id: s.id, status: "SUBMITTED", viblockToken: null, vibeBlocksToken: null,
      slotDate: s.slotDate, sessionNumber: s.sessionNumber, slotNumber: s.slotNumber,
      team: { name: s.teamName ?? "", members: readTeamMembers(s.teamMembers).map((m) => m.name) },
    };
  }
  for (const r of existingRegs) {
    const vb = r.viblockToken ? parseVibeBlocksToken(r.viblockToken) : null;
    existingRegistrations[r.walkInCompetitionId] = {
      id: r.id, status: r.status,
      viblockToken: vb ? null : r.viblockToken,
      vibeBlocksToken: vb?.entryToken ?? null,
      slotDate: r.slotDate, sessionNumber: r.sessionNumber, slotNumber: r.slotNumber,
      team: r.team ? { name: r.team.name, members: r.team.members.map((m) => m.participant.name) } : null,
    };
  }

  const surveys = await portalSurveys({ type: "PARTICIPANT", id: participant.id });

  return (
    <>
    <div className="mb-5 empty:hidden"><SurveyBanner surveys={surveys} base="/participant/surveys" lang="ms" /></div>
    <DashboardClient
      participant={{
        id:         participant.id,
        name:       participant.name,
        ic:         selfIc || null,
        gender:     participant.gender,
        eduLevel:   participant.eduLevel,
        classGrade: participant.classGrade,
        contingent: participant.contingent ?? { name: "—", shortName: null },
      }}
      teams={teamsData}
      totalTeams={totalTeams}
      competitions={competitionsData}
      totalCompetitions={totalCompetitions}
      walkInCompetitions={walkInData}
      existingRegistrations={existingRegistrations}
      quizzlyCompetitions={quizzlyData}
      eventEntries={eventEntries}
      soloExempt={soloExempt}
      fc1Competitions={fc1Data}
      droneTeams={droneData}
      droneIndividual={droneIndividualData}
      quizzlyRegistered={!!participant.quizzlyAccess}
      hasIc={!!participant.ic?.replace(/\D/g, "")}
    />
    </>
  );
}
