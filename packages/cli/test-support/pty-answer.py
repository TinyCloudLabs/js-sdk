"""Run a command in a narrow PTY, optionally sending an answer on Choice:."""
import errno
import fcntl
import json
import os
import pty
import select
import signal
import struct
import sys
import termios
import time

answer, *argv = sys.argv[1:]
pid, master = pty.fork()
if pid == 0:
    fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack("HHHH", 24, 40, 0, 0))
    os.execvp(argv[0], argv)

output = b""
answered = False
deadline = time.monotonic() + 8
try:
    while True:
        ready, _, _ = select.select([master], [], [], max(0, deadline - time.monotonic()))
        if not ready:
            os.kill(pid, signal.SIGKILL)
            break
        try:
            output += os.read(master, 4096)
        except OSError as error:
            if error.errno != errno.EIO:
                raise
            break
        if answer and not answered and b"Choice:" in output:
            if target := os.environ.get("TEST_NEW_CLIENT_BEFORE_ANSWER"):
                os.mkdir(target)
            os.write(master, answer.encode())
            answered = True
finally:
    os.close(master)
    _, status = os.waitpid(pid, 0)

print(json.dumps({"status": os.waitstatus_to_exitcode(status), "output": output.decode("utf8", "replace")}))
