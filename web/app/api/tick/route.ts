import { NextResponse } from "next/server";
import { IS_CONFIGURED } from "@/lib/config";
import { tick } from "@/lib/server/ghost-runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Advances a game from the server side, driven purely by on-chain state:
 *  - relays KMS-signed public decryptions when a reveal is pending (any game; permissionless)
 *  - plays the Ghost Players' turns in Solo games (join, encrypted action, encrypted vote)
 * The response contains only tx hashes — never a Ghost's role, action or vote.
 */
export async function POST(req: Request) {
  if (!IS_CONFIGURED) return NextResponse.json({ error: "contract not configured" }, { status: 503 });
  let gameId: bigint;
  try {
    const body = (await req.json()) as { gameId?: string | number };
    gameId = BigInt(body.gameId ?? "");
    if (gameId <= 0n) throw new Error();
  } catch {
    return NextResponse.json({ error: "invalid gameId" }, { status: 400 });
  }
  try {
    const report = await tick(gameId);
    return NextResponse.json(report);
  } catch (e) {
    // A load-balanced RPC backend can lag a block behind the one that saw createGame.
    if (/GameNotFound/.test((e as Error).message)) return NextResponse.json({ phase: -1, sent: [], waiting: ["game not visible on this RPC node yet"], errors: [] });
    console.error(`[${new URL(req.url).pathname}]`, (e as Error).message);
    return NextResponse.json({ error: (e as Error).message.slice(0, 300) }, { status: 500 });
  }
}
