export interface KFactor {
  activatedSessions: number;
  invitesSent: number;
  referredSignups: number;
  invitesPerUser: number;
  inviteConversionRate: number;
  kFactor: number;
}

/** K = i × c, i = invites ÷ activated sessions, c = referred signups ÷ invites. */
export function kFactor(activatedSessions: number, invitesSent: number, referredSignups: number): KFactor {
  const i = activatedSessions > 0 ? invitesSent / activatedSessions : 0;
  const c = invitesSent > 0 ? referredSignups / invitesSent : 0;
  return { activatedSessions, invitesSent, referredSignups, invitesPerUser: i, inviteConversionRate: c, kFactor: i * c };
}
