# Security

Wait For It holds things people have chosen not to be able to open early. We take reports
seriously.

## Reporting a problem

Please do not open a public issue for a security problem. Use GitHub's private
vulnerability reporting on this repository ("Security" tab → "Report a vulnerability").

Include what you found, how to reproduce it and what an attacker could do with it.
We aim to reply within 3 working days and to keep you informed until it is fixed.

## In scope

- Opening locked content before its time, or without the owner's keys
- Reading another user's data, sessions or audit history
- Signing in as someone else, or keeping a session after sign-out
- Escrow key release outside the documented rules
- Secrets or personal data in logs, errors or responses

## Design

How locking, keys and escrow work is described in [docs/architecture.html](docs/architecture.html).
Content is encrypted in the browser; the server never sees vault passwords, recovery codes
or decrypted content.
