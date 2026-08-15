import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/require";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await requireAuth();
  if (!session) {
    return NextResponse.json({ data: { authenticated: false } });
  }
  return NextResponse.json({
    data: {
      authenticated: true,
      user: {
        id: session.user.id,
        email: session.user.email,
        role: session.user.role,
      },
    },
  });
}