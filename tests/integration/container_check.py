"""Inspect only the test project, without printing credentials or environment."""
import json
import subprocess
import sys


def docker(*args):
    return subprocess.check_output(["docker", *args], encoding="utf8").strip()


def check(project):
    compose = ["compose", "-p", project]
    for svc, uid in {"gateway": 101, "web": 1000, "engine": 10001, "db": 70}.items():
        cid = docker(*compose, "ps", "-q", svc)
        if not cid:
            raise RuntimeError(svc + " is not running")
        fields = ("Config.User", "HostConfig.ReadonlyRootfs", "HostConfig.CapDrop",
                  "HostConfig.SecurityOpt", "HostConfig.PortBindings",
                  "HostConfig.PidsLimit", "HostConfig.Memory", "State.Health.Status")
        fmt = "\t".join("{{json ." + field + "}}" for field in fields)
        result = docker("inspect", "--format", fmt, cid)
        user, ro, dropped, opts, ports, pids, mem, health = map(json.loads, result.split("\t"))
        assert int(user.split(":")[0]) == uid and ro and "ALL" in dropped
        assert "no-new-privileges:true" in opts and health == "healthy" and pids > 0 and mem > 0
        if svc == "gateway":
            assert ports == {"8443/tcp": [{"HostIp": "127.0.0.1", "HostPort": "18515"}]}
        else:
            assert not ports
        print("PASS", svc, "UID", uid, "readonly, cap_drop ALL, no-new-privileges, healthy,",
              "port mapping", ports or "none", "pids", pids, "MiB", mem // (1024 * 1024))
    sql = ("SELECT rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls "
           "FROM pg_roles WHERE rolname=current_user")
    flags = docker(*compose, "exec", "-T", "db", "sh", "-ec",
                   'PGPASSWORD="$APP_PASSWORD" psql -Xw -h 127.0.0.1 -U jiaoyan -d jiaoyan -Atc "$1"',
                   "psql", sql)
    assert flags == "f|f|f|f|f"
    print("PASS DB app role", flags, "(superuser, create role, create db, replication, bypass RLS)")
    for network in ("storage", "research"):
        assert docker("network", "inspect", "--format", "{{.Internal}}", project + "_" + network) == "true"
        print("PASS", network, "is internal")


if __name__ == "__main__":
    if not __debug__:
        sys.exit("Do not disable assertions")
    check("openhai-qa-1215")

