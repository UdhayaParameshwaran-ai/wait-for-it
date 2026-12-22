-- When drand was down, the worker gives a note its first day again. It may change nothing else in a note.
GRANT UPDATE (opened_at) ON notes.notes TO wfi_worker;
