import { statfs } from "node:fs/promises";
import { cpus, freemem, totalmem } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { databasePool } from "../postgres/client";

function cpuSample() {
  let total = 0,
    idle = 0;
  for (const { times } of cpus()) {
    total += times.user + times.nice + times.sys + times.irq + times.idle;
    idle += times.idle;
  }
  return { total, idle };
}

async function cpuPercent() {
  const start = cpuSample();
  await delay(160);
  const end = cpuSample();
  const total = end.total - start.total;
  return total > 0
    ? Math.max(
        0,
        Math.min(100, Math.round(100 * (1 - (end.idle - start.idle) / total))),
      )
    : null;
}

// The worker is the only service that can write snapshots. The Web process
// can only ask for one fixed operation, never specify a path or command.
export async function operations() {
  const [cpu, disk, queue] = await Promise.all([
    cpuPercent(),
    statfs(process.env.PAPERNOOK_DATA_DIR || "/data").catch(() => null),
    databasePool()
      .query<{ status: string; at: Date | null }>(
        `
      SELECT CASE WHEN heartbeat > now() - interval '45 seconds' OR
          (status='running' AND changed > now() - interval '20 minutes')
        THEN status ELSE 'unavailable' END AS status, changed AS at
      FROM openhai_identity.snapshots WHERE singleton`,
      )
      .catch(() => null),
  ]);
  const memoryTotal = totalmem();
  return {
    metrics: {
      cpuPercent: cpu,
      memoryUsed: memoryTotal - freemem(),
      memoryTotal,
      diskUsed: disk ? (disk.blocks - disk.bfree) * disk.bsize : null,
      diskTotal: disk ? disk.blocks * disk.bsize : null,
    },
    backup: queue?.rows[0] ?? { status: "unavailable", at: null },
  };
}

export async function requestBackup() {
  const result = await databasePool().query(`
    UPDATE openhai_identity.snapshots SET status='pending',changed=now()
    WHERE singleton AND heartbeat > now() - interval '45 seconds'
      AND status IN ('idle','success','failed')
      AND (changed IS NULL OR changed < now() - interval '60 seconds')`);
  if (result.rowCount !== 1) throw new Error("备份服务繁忙或未启动");
}
