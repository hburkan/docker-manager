export const CONTAINER_ID_PATTERN = /^[a-fA-F0-9]{4,64}$/;

export function isValidContainerId(id: string): boolean {
  return CONTAINER_ID_PATTERN.test(id);
}