import { readExploreSession } from '@/server/browserApiProxy';

export async function GET() {
  return Response.json(await readExploreSession(), {
    headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' },
  });
}
