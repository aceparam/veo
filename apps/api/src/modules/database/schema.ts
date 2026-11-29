// There are no tables yet.
//
// Each module declares its own tables in `src/modules/<name>/schema.ts`, and
// `drizzle-kit generate` reads every such file (see `drizzle.config.ts`). The
// tool needs at least one file to read, which is the only reason this one
// exists. Another module never imports a module's tables: it calls the
// functions that module exports.
export {};
