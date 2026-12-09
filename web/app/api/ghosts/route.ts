import { NextResponse } from "next/server";
import { IS_CONFIGURED } from "@/lib/config";
import { ghostRoster } from "@/lib/server/ghost-runner";
import { keeper } from "@/lib/server/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public addresses of the Ghost Players (never keys) and server capability flags. */
export async function GET() {
  const roster = ghostRoster();
  return NextResponse.json({
    contractConfigured: IS_CONFIGURED,
    soloEnabled: IS_CONFIGURED && !!roster,
    keeperEnabled: IS_CONFIGURED && !!keeper(),
    keeper: keeper()?.account?.address ?? null,
    ghosts: roster ?? [],
  });
}
