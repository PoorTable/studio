# Studio on Linux

Studio runs every agent in a sandbox. On Linux that needs three programs:

```bash
sudo apt-get install bubblewrap socat ripgrep
```

## Ubuntu: "The sandbox can't start on this computer"

Ubuntu's security rules (AppArmor) stop ordinary programs from making namespaces of their own, which is how the sandbox keeps an agent apart from the rest of your computer. Ubuntu's own rule for `bubblewrap` lets it start, but takes away the rights of what it starts.

These commands replace that rule with [Studio's](../packages/boundary/linux/studio-bwrap). Run them in Studio's folder:

```bash
sudo ln -s /etc/apparmor.d/bwrap-userns-restrict /etc/apparmor.d/disable/
sudo apparmor_parser -R /etc/apparmor.d/bwrap-userns-restrict
sudo cp packages/boundary/linux/studio-bwrap /etc/apparmor.d/
sudo apparmor_parser -r /etc/apparmor.d/studio-bwrap
```

**What this changes:** any program on your computer can then make namespaces by starting `bubblewrap`, not only Studio. Ubuntu blocks that because it has helped attackers use faults in Linux itself. The protection stays on for programs that don't go through `bubblewrap`.

To undo it:

```bash
sudo apparmor_parser -R /etc/apparmor.d/studio-bwrap
sudo rm /etc/apparmor.d/studio-bwrap /etc/apparmor.d/disable/bwrap-userns-restrict
sudo apparmor_parser -r /etc/apparmor.d/bwrap-userns-restrict
```
