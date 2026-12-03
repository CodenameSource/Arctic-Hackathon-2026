import { z } from "zod";

const line = (max = 180) => z.string().trim().min(1).max(max);
const url = z.string().url().regex(/^https?:\/\//i);
const source = z.object({ label: line(70), url });
const personId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const event = z.object({
  name: line(), date: z.iso.date(), when: line(), location: line(),
  access: line(), source,
});

export const buyerMapSchema = z.object({
  authority: z.object({ name: line(), source }),
  award: z.object({ status: z.enum(["undisclosed", "role_only", "named"]), role: line().nullable(), personId: personId.nullable(), source }),
  reviewBody: z.object({ name: line(), source }).nullable(),
  questions: z.object({ deadline: z.iso.date().nullable(), channel: source }).nullable(),
  people: z.array(z.object({
    id: personId,
    name: line(90),
    role: line(),
    organization: line(),
    kind: z.enum(["clarification", "buyer", "partner", "market"]),
    source,
    linkedin: url.nullable(),
    photo: url.nullable(),
    photoSource: source.optional(),
    contact: source.extend({
      kind: z.enum(["office", "direct"]),
      phone: z.string().regex(/^\+?[\d ().-]{7,30}$/).nullable(),
    }).nullable(),
    experience: line().nullable(),
    approach: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("partner"), contact: source, opener: line(1000), followUp: line() }),
      z.object({ kind: z.literal("event"), event, opener: line(1000), followUp: line() }),
    ]).nullable(),
  })).max(6),
  projects: z.array(z.object({ name: line(), people: z.array(personId).min(1).max(4), source })).max(3),
  partners: z.array(z.object({
    organization: line(), name: line(), reason: line(240), checks: z.array(line(180)).max(3),
    personId: personId.nullable(), source, contact: source,
  })).max(3),
  sharedPartnerCheck: line(240).nullable(),
  requirement: z.object({ name: line(), detail: line(240), sources: z.array(source).min(1).max(2) }).nullable(),
}).superRefine((map, ctx) => {
  const people = new Map(map.people.map((person) => [person.id, person]));
  if (people.size !== map.people.length) ctx.addIssue({ code: "custom", message: "Person ids must be unique" });
  if (map.award.status === "named" && (!map.award.personId || people.get(map.award.personId)?.kind !== "buyer"))
    ctx.addIssue({ code: "custom", path: ["award"], message: "A named award decision-maker must be a cited buyer person" });
  if (map.award.status !== "named" && map.award.personId !== null)
    ctx.addIssue({ code: "custom", path: ["award"], message: "Only a named award decision-maker can have a person id" });
  if (map.award.status === "role_only" && !map.award.role)
    ctx.addIssue({ code: "custom", path: ["award"], message: "A role-only decision requires a title" });
  for (const [i, project] of map.projects.entries()) {
    if (new Set(project.people).size !== project.people.length || project.people.some((id) => !people.has(id)))
      ctx.addIssue({ code: "custom", path: ["projects", i], message: "Project members must reference distinct people in the map" });
  }
  for (const [i, partner] of map.partners.entries()) {
    if (partner.personId !== null && people.get(partner.personId)?.kind !== "partner")
      ctx.addIssue({ code: "custom", path: ["partners", i], message: "A partner contact must reference a partner person" });
  }
  for (const [i, person] of map.people.entries()) {
    if ((person.approach?.kind === "partner" && person.kind !== "partner") ||
        (person.approach?.kind === "event" && person.kind !== "market"))
      ctx.addIssue({ code: "custom", path: ["people", i], message: "Use partner approaches for teaming and event approaches for market engagement" });
  }
});

export const buyerPortraitSchema = z.object({
  id: personId,
  name: line(90),
  organization: line(),
  file: z.string().regex(/^[a-z0-9_-]+\.(?:png|jpe?g)$/i),
  source,
  placeholder: z.boolean().optional(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  size: z.number().min(0.02).max(1),
  aspect: z.number().positive(),
});

type ResearchedMap = z.infer<typeof buyerMapSchema>;
export type BuyerPortrait = z.infer<typeof buyerPortraitSchema>;
export type BuyerPerson = ResearchedMap["people"][number] & {
  portrait?: Pick<BuyerPortrait, "source" | "placeholder" | "x" | "y" | "size" | "aspect"> & { url: string };
};
export type BuyerMap = Omit<ResearchedMap, "people"> & { people: BuyerPerson[] };
export type StoredBuyerMap = BuyerMap & { origin?: "demo" | "keenable" };
export type BuyerSource = BuyerMap["authority"]["source"];
export type Outreach = Record<string, { startedAt: string; sentAt?: string; paused: boolean }>;

export function isOrganizationContact(person: BuyerPerson): boolean {
  return person.name.toLowerCase() === person.organization.toLowerCase() ||
    (person.kind === "clarification" && /\b(?:vergabestelle|procurement (?:office|department|team))\b/i.test(person.name));
}

const isNamedBuyerContact = (person: BuyerPerson) => person.kind !== "partner" && !isOrganizationContact(person);

export function hasNamedBuyerContact(map: BuyerMap): boolean {
  return map.people.some(isNamedBuyerContact);
}

/** Rebuild the buyer side from verified evidence and keep the new supplier leads. */
export function withBuyerEvidence(map: BuyerMap, evidence: BuyerMap): BuyerMap {
  const buyerPeople = evidence.people.filter(isNamedBuyerContact);
  const buyerIds = new Set(buyerPeople.map(({ id }) => id));
  const people = [...buyerPeople, ...map.people.filter(({ id, kind }) => kind === "partner" && !buyerIds.has(id))].slice(0, 6);
  const ids = new Set(people.map(({ id }) => id));
  const projects = new Map<string, BuyerMap["projects"][number]>();
  for (const project of [...evidence.projects, ...map.projects]) {
    const members = project.people.filter((id) => ids.has(id));
    const key = `${project.source.url} ${project.name.toLowerCase()}`;
    if (members.length && !projects.has(key)) projects.set(key, { ...project, people: members });
  }
  const { award } = evidence;
  return buyerMapSchema.parse({
    ...map,
    award: award.status === "named" && (award.personId === null || !buyerIds.has(award.personId))
      ? { ...award, status: award.role ? "role_only" : "undisclosed", personId: null } : award,
    reviewBody: evidence.reviewBody ?? map.reviewBody,
    questions: evidence.questions?.deadline ? evidence.questions : map.questions ?? evidence.questions,
    people,
    projects: [...projects.values()].slice(0, 3),
    partners: map.partners.map((lead) => lead.personId && (!ids.has(lead.personId) || buyerIds.has(lead.personId))
      ? { ...lead, personId: null } : lead),
  });
}
