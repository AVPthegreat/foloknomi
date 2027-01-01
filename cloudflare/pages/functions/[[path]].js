// Everything that is not a file (/ws, /api, /healthz: see client/public/_routes.json) goes to the game server.
export const onRequest = ({ request, env }) => env.HUB.get(env.HUB.idFromName('hub'), { locationHint: 'apac' }).fetch(request);
