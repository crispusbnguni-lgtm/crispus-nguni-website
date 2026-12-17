
import { NextResponse } from "next/server";
import { logout } from "@/lib/auth";
import { reportAuthOperationFailure } from "@/lib/auth-diagnostics";

export async function POST() {
  try {
    await logout();

    return NextResponse.json(
      {
        success: true,
        message: "Logged out successfully.",
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    reportAuthOperationFailure("LOGOUT", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to log out.",
      },
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }
}
