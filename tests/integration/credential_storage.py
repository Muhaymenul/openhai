"""Check the representation of a generated test account in its disposable PostgreSQL instance."""
import hashlib
import json
import os
import re
import secrets
import subprocess
from test_accounts import Browser


def exercise(project):
    if not re.fullmatch(r"openhai-accounts-[a-z0-9-]{1,32}", project):
        raise ValueError("Use the name of an isolated openhai-accounts-* QA project")
    browser = Browser()
    username = "test_" + secrets.token_hex(7)
    password, key = secrets.token_hex(24), secrets.token_hex(25)

    def row():
        # Only the randomly generated test username can be selected. No credentials enter argv.
        sql = """SELECT json_build_array(a.digest,a.encrypted,s.token)
                 FROM openhai_identity.accounts a JOIN openhai_identity.sessions s ON s.account=a.id
                 WHERE a.username=:'name';"""
        result = subprocess.run(
            ["docker", "compose", "-p", project, "exec", "-T", "db", "sh", "-c",
             'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -X -U research_admin -d jiaoyan -At -v ON_ERROR_STOP=1 -v name="$1"',
             "check", username],
            cwd=os.environ["OPENHAI_QA_STATE"], input=sql.encode(), check=True, stdout=subprocess.PIPE,
        )
        return json.loads(result.stdout)

    browser.call("account", "POST", dict(action="register", username=username, password=password))
    data = dict(provider="ecnu", model="ecnu-plus", apiKey=key)
    try:
        browser.call("account", "PUT", data)
        digest, encrypted, token = row()
        assert re.fullmatch(r"[a-f0-9]{32}\.[a-f0-9]{64}", digest) and password not in digest
        assert token == hashlib.sha256(browser.cookie.partition("=")[2].encode()).hexdigest()
        assert encrypted and key not in encrypted
        browser.call("account", "PUT", data)
        assert row()[1] not in ("", encrypted)
        print("PASS stored password digest and session hash, distinct ciphertext for repeated key")
    finally:
        browser.call("account", "DELETE")
    assert not row()[1]
    browser.call("account", "POST", dict(action="logout"))
    print("PASS personal credential removed from active database row")


if __name__ == "__main__":
    if os.environ.get("OPENHAI_QA") != "disposable" or not __debug__:
        raise SystemExit("Requires OPENHAI_QA=disposable and Python assertions")
    exercise(os.environ["OPENHAI_QA_PROJECT"])

