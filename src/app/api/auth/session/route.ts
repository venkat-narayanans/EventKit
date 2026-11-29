import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({
      mode: "local-first",
      authenticated: false,
      user: null,
    });
  }

  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return NextResponse.json({
      mode: "supabase",
      authenticated: false,
      user: null,
    });
  }

  return NextResponse.json({
    mode: "supabase",
    authenticated: true,
    user: {
      id: data.user.id,
      email: data.user.email,
    },
  });
}
