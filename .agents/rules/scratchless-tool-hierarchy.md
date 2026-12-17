# Scratchless-First & Safe Tool Hierarchy (CRITICAL)

- Never run multi-line inline scripts for file edits or source mutations; single-line read-only queries are allowed.
- Do not create throwaway `.py` scripts in `scratch/` to bypass file tools.
- In PowerShell on Windows, multi-line command strings trigger destructive escaping loops (`\`, quotes, `\a`, `\b`, `\U`), wasting turns and corrupting text. Use PowerShell 5.1 compatible flags (avoid `-Skip` etc.).
- Mandatory Hierarchy:
  1. Primary: Use native surgical file tools (`read_file`, `edit_file`, `write_file`).
  2. Single-Attempt Circuit Breaker: If any CLI command fails with a syntax/escaping error (`SyntaxError`, bad escape, charmap), STOP immediately. Do NOT attempt to fix quoting in-line. Revert to native file tools.
  3. Batch & System Tools (Scratchless-First): Use `scratchless` CLI (`scratchless batch-replace`, `grep-context`, `dir-stats`, `port-wait`, `doc-extract`, `smart-patch`) for multi-file operations.
  4. Zero Scratch Litter: Never write temporary `.py` patch, edit, or audit scripts into `scratch/`.
