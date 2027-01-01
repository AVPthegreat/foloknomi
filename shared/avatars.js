// The characters a player can pick (drawn in client/src/ui/Buddy.jsx). Shared by the server, which checks the id
// and hands every seat a different one, and by the client.
export const AVATARS = [
  { id: 'fox', name: 'Fox' }, { id: 'cat', name: 'Cat' }, { id: 'panda', name: 'Panda' }, { id: 'robot', name: 'Robot' },
  { id: 'astronaut', name: 'Astronaut' }, { id: 'owl', name: 'Owl' }, { id: 'frog', name: 'Frog' }, { id: 'penguin', name: 'Penguin' },
  { id: 'founder', name: 'Founder' }, { id: 'director', name: 'Director' }, { id: 'alien', name: 'Alien' }, { id: 'bear', name: 'Bear' },
];
export const isAvatar = (id) => AVATARS.some((a) => a.id === id);
// The wanted one if it is free, else the first free one (more characters than seats, so there always is one).
export function freeAvatar(taken, wanted, prefer = []) {
  const used = new Set(taken);
  if (isAvatar(wanted) && !used.has(wanted)) return wanted;
  return [...prefer, ...AVATARS.map((a) => a.id)].find((id) => !used.has(id)) || AVATARS[0].id;
}
