# Rescue prompt for the old device (hanging by a thread)

Paste everything below the line into Claude Code or Codex on the old device. The order matters: the smallest and most irreplaceable data first, because the device may die at any moment.

---

This device is physically failing: charging works only intermittently and it may switch off at any moment. Your only job is to **get the user's work off it, smallest and most irreplaceable first**. Work in short steps, and report after each one which step finished, so a sudden shutdown loses as little as possible.

## Rules

- **No builds, installs, updates, model loading or training.** No `npm install`, no `pip install`, no `apt upgrade`, no llama.cpp runs. Anything heavy drains the battery and heats a broken device.
- **Never delete anything**, never `git reset`, never force-push, never "clean up".
- **Never print secrets** (`.env`, tokens, keys). Secrets go only into an encrypted archive, never plain onto the USB stick or GitHub.
- Ask the user before creating a new GitHub repo; private only.

## Step 1: inventory (2 minutes, read-only)

- Device and space: `df -h ~ /storage/emulated/0`; list mounted USB storage: `ls /storage`. The stick shows as `XXXX-XXXX`. If Termux storage access is missing, ask the user to run `termux-setup-storage`.
- Sizes: `du -sh ~/* ~/.[!.]* 2>/dev/null | sort -h | tail -40`. Do the same inside the proot home if there is one (`/data/data/com.termux/files/usr/var/lib/proot-distro/installed-rootfs/*/root`).
- **Every git repo** with unpushed or uncommitted work:
  ```sh
  find ~ -name .git -type d -prune 2>/dev/null
  ```
  For each repo, run `git -C <repo> status --porcelain | head`, `git -C <repo> log --oneline @{u}.. 2>/dev/null | head` and `git -C <repo> remote -v`.
- **Model work:** find trained weights, datasets, configs and notes:
  ```sh
  find ~ \( -name "*.gguf" -o -name "*.safetensors" -o -name "*.pt" -o -name "*.bin" -o -name "*.onnx" -o -name "*.jsonl" -o -name "*.parquet" \) -size +1M 2>/dev/null
  ```
  Give each one's size, and label it **own** (the user's trained micro models, datasets, results) or **downloadable** (base models such as Qwen, which can be fetched again).
- Write the inventory to `/storage/emulated/0/Rescue/inventory.txt` and show the user a short table: what, size, priority.

## Step 2: push code to GitHub (fast, small)

For every repo with work not on GitHub:

```sh
git add -A
git commit -m "Rescue snapshot $(date +%F)"
git push
```

- **Check before `git add -A`** that no `.env`, key or file over 50 MB is about to be added. If one is, leave it out and list it for step 3.
- A repo with no remote: ask the user, then `gh repo create <name> --private --source . --push`.
- Report which repos are now safe on GitHub.

## Step 3: irreplaceable data to the stick

Termux can write to a USB stick only in `/storage/XXXX-XXXX/Android/data/com.termux/files/`. Otherwise write to `/storage/emulated/0/Rescue/` and the user copies that folder to the stick with the phone's file manager.

- **Order:**
  1. the user's own trained micro models and their configs and training scripts;
  2. datasets and the deterministic RAG data;
  3. research notes and results;
  4. `~/.claude` and `~/.codex` (memories, settings);
  5. anything else listed as own in step 1.
- **One archive per item:** `tar -cf <name>-$(date +%F).tar <path>`, so a cut-off copy breaks only one archive.
  - Exclude `node_modules`, `.venv`, `__pycache__` and caches.
  - Split anything over 3.9 GB, because sticks are often FAT32: `| split -b 3900M - <name>.tar.part-`.
- **Secrets and private family material** (`.env` files, keys, `story/refs`, family voice or photo files) go encrypted only: `tar -c <paths> | gpg -c --cipher-algo AES256 -o secrets-$(date +%F).tar.gpg` (or `age -p`). The user types the passphrase and keeps it outside this device.
- **After each archive:** `sha256sum <archive> >> SHA256SUMS`, then report it.

## Step 4: downloadable things last

Base models (Qwen etc.) and other re-downloadable files: copy them only if there is time and battery left. List their exact names and versions in `inventory.txt` so they can be fetched again on the PC.

## Step 5: verify

On the stick (or `Rescue/`), run `sha256sum -c SHA256SUMS`, then list each archive's contents (`tar -tf <archive> | head`).

Tell the user:

- what is safe on GitHub;
- what is safe on the stick, with the checksums verified;
- what was not saved, and why.
