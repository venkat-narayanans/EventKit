import os from "os";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function isPrivateLanIpv4(ip: string): boolean {
  if (ip.startsWith("192.168.") || ip.startsWith("10.")) return true;
  const parts = ip.split(".").map(Number);
  return parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31;
}

function getInterfacePriority(name: string, ip: string): number {
  const lower = name.toLowerCase();
  if (/wi-?fi|wlan|en0|airport|wireless/.test(lower)) return 0;
  if (/ethernet|eth0|en\d/.test(lower) && !/vethernet|wsl|hyper-v|docker|vmware|virtual/.test(lower)) {
    return 1;
  }
  if (/vethernet|wsl|hyper-v|docker|vmware|virtualbox|loopback/.test(lower)) return 5;
  if (isPrivateLanIpv4(ip)) return 2;
  return 4;
}

export async function GET() {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ primaryIp: null, addresses: [] });
  }

  const interfaces = os.networkInterfaces();
  const candidates: Array<{ name: string; address: string; priority: number }> = [];

  for (const [name, list] of Object.entries(interfaces)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family !== "IPv4" || info.internal) continue;
      if (info.address.startsWith("169.254.")) continue;
      candidates.push({
        name,
        address: info.address,
        priority: getInterfacePriority(name, info.address),
      });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);

  return NextResponse.json({
    primaryIp: candidates[0]?.address || null,
    addresses: candidates.map(({ name, address }) => ({ name, address })),
  });
}
