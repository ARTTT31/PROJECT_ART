"""Pure business rules (validation, parsing, defaults) with no I/O.

Moved out of ``app.core`` so core stays limited to runtime infrastructure
(config, database, security, middleware), while these modules can be imported
by services, endpoints, tests and migrations without pulling in the app stack.
"""
