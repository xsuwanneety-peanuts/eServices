export interface SearchablePerson {
  name: string;
  position?: string;
  departmentName?: string;
  email?: string;
}

/** The people every typed word is found in (name, position, department or email); a match in the name comes first. */
export const searchPeople = <P extends SearchablePerson>(people: P[], query: string): P[] => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return people;
  const hasAll = (text: string) => words.every(word => text.toLowerCase().includes(word));
  const found = people.filter(p => hasAll([p.name, p.position, p.departmentName, p.email].filter(Boolean).join(' ')));
  return [...found.filter(p => hasAll(p.name)), ...found.filter(p => !hasAll(p.name))];
};
