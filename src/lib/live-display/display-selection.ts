export type LiveDisplaySelectionConfig = {
  matchIds: string[];
};

export function readLiveDisplayMatchIds(config: unknown): string[] {
  if (!config || typeof config !== "object" || Array.isArray(config)) return [];
  const displayControl = (config as Record<string, unknown>).displayControl;
  if (!displayControl || typeof displayControl !== "object" || Array.isArray(displayControl)) return [];
  const matchIds = (displayControl as Record<string, unknown>).matchIds;
  if (!Array.isArray(matchIds)) return [];
  return [...new Set(matchIds.filter((id): id is string => typeof id === "string" && id.length > 0))];
}

export function withLiveDisplayMatchIds(config: unknown, matchIds: string[]): Record<string, unknown> {
  const base = config && typeof config === "object" && !Array.isArray(config)
    ? config as Record<string, unknown>
    : {};
  const currentControl = base.displayControl && typeof base.displayControl === "object" && !Array.isArray(base.displayControl)
    ? base.displayControl as Record<string, unknown>
    : {};
  return {
    ...base,
    displayControl: {
      ...currentControl,
      matchIds: [...new Set(matchIds)],
    } satisfies LiveDisplaySelectionConfig,
  };
}
