export type PushTaskArgs = {
  title: string;
  description?: string;
  priority?: "urgent" | "high" | "medium" | "low";
};

export function pushTask(args: PushTaskArgs) {
  return {
    status: "not_configured",
    title: args.title,
    message: "Linear integration is unavailable. No task was created locally or in Linear.",
    fallback: `Create manually: "${args.title}" (${args.priority ?? "medium"} priority)`,
  };
}
