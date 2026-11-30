"""Read-only preflight for the official local Graph HTTP process."""
import importlib.util
import sys
from shutil import which


def main():
    missing = [name for name in ("langgraph_api", "langgraph_cli") if importlib.util.find_spec(name) is None]
    executable = which("langgraph", path=sys.executable.rsplit("/", 1)[0])
    if missing or not executable:
        print("Official Graph HTTP runtime unavailable in this Python environment.", file=sys.stderr)
        for name in missing:
            print(f"Missing module: {name}", file=sys.stderr)
        if not executable:
            print("Missing langgraph executable beside the selected Python interpreter.", file=sys.stderr)
        return 2
    print(f"Graph HTTP runtime available at {executable}.")
    print("Execution also needs an isolated usage spool and the existing gateway-owned accounting context.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
