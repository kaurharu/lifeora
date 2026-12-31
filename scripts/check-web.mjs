// On Vercel, stops a build that would not find the Lifeora server.
const url = process.env.EXPO_PUBLIC_API_URL ?? '';
if (process.env.VERCEL && !/^https:\/\/[^\s/]+$/.test(url)) {
  console.error(`\nEXPO_PUBLIC_API_URL is ${url ? 'not right' : 'missing'}. In Vercel, open Settings > Environment Variables and set it to the Render address,\nfor example https://lifeora-server.onrender.com with no slash at the end. Then redeploy.\n`);
  process.exit(1);
}
