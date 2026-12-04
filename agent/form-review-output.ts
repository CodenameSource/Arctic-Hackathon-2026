import { extractFormAction, formAction, FORM_SECTIONS, type FormChatAction } from "./form-chat-contract.ts";

const string = { type: "string" } as const;
const object = (properties: Record<string, unknown>) => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
});
const edit = { field: string, value: string };

/** The SDK negotiates JSON output separately from the chat prose. Only these action shapes can be produced. */
export const formReviewOutputSchema = object({
  reply: { ...string, description: "Short user-facing reply. Do not copy raw machine output into this field." },
  action: {
    description: "Null for explanation or missing evidence; a typed proposal for explicitly requested edits or section navigation.",
    anyOf: [
      { type: "null" },
      object({ kind: { type: "string", enum: ["open_section"] }, section: { type: "string", enum: FORM_SECTIONS } }),
      object({ kind: { type: "string", enum: ["suggest_edit"] }, ...edit }),
      object({ kind: { type: "string", enum: ["suggest_edits"] }, edits: { type: "array", items: object(edit) } }),
    ],
  },
});

export function structuredFormReply(data: unknown): { reply: string; action: FormChatAction | null } | undefined {
  if (!data || typeof data !== "object" || Array.isArray(data)) return;
  const value = data as Record<string, unknown>;
  if (typeof value.reply !== "string" || !Object.hasOwn(value, "action")) return;
  const action = formAction(value.action) ?? null;
  // Never recover an action from prose if a structured property exists, even when it is malformed or explicitly null.
  const reply = extractFormAction(value.reply).reply.trim();
  if (!reply && !action) return;
  return { reply: reply || "Review this suggestion before applying it.", action };
}
