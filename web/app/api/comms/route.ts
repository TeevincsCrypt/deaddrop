import { NextResponse } from "next/server";
import { IS_CONFIGURED } from "@/lib/config";
import { ghostComms } from "@/lib/server/ghost-runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Public Ghost statements for a Solo game (what the Ghosts "say" on the channel). */
export async function GET(req: Request) {
  if (!IS_CONFIGURED) return NextResponse.json({ statements: [] });
  const id = new URL(req.url).searchParams.get("gameId");
  try {
    const statements = await ghostComms(BigInt(id ?? "0"));
    return NextResponse.json({ statements });
  } catch (e) {
    console.error(`[${new URL(req.url).pathname}]`, (e as Error).message);
    return NextResponse.json({ statements: [], error: (e as Error).message.slice(0, 300) }, { status: 500 });
  }
}
