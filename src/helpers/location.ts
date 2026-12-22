import locationMappings from '../assets/locationMappings.json';

const buildingNames: Partial<Record<string, string>> = locationMappings;

/**
 * Where a building's name ends: at a space after Chinese, or where Chinese
 * meets anything else, which starts the room (`A302`, `-4-101`, `(东)301`).
 */
const BUILDING_AND_ROOM =
  /^(.*?\p{Script=Han})(?:\s+|(?=[^\p{Script=Han}\s]))(.*[\p{L}\p{N}].*)$/u;

/**
 * A class location's building and room: `六教6A414` is `六教` and `6A414`.
 * One without a room (`陈明游泳馆`) is all building, and one that names no
 * building in Chinese (`6A101`) is all room; the other part is then empty.
 */
export const splitLocation = (location: string) => {
  const text = location.trim();
  const [, building, room] = BUILDING_AND_ROOM.exec(text) ?? [];
  if (building && room) {
    return { building, room };
  }
  return /\p{Script=Han}$/u.test(text)
    ? { building: text, room: '' }
    : { building: '', room: text };
};

/** `location` after its building's full name, if `locationMappings` has it. */
export const addBuildingName = (location: string) => {
  const text = location.trim();
  const name = buildingNames[splitLocation(text).building];
  return name ? `${name} ${text}` : text;
};
