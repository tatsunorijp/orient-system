// Static SQL shared by primary lookup, transactional replacement and cleanup.
export const databaseTime =
  "CAST(round(unixepoch('subsec') * 1000) AS INTEGER)";
export const expiryPredicate = `expires_at <= ${databaseTime}`;
