export interface Account {
  id: string;
  username: string;
  fullName: string;
  avatar: string;
  verified: boolean;
  private: boolean;
  /** Set when Instagram itself says so in the list. Its absence proves nothing. */
  followsViewer?: true;
  /** Set when Instagram says the account has no photo of its own. */
  noPhoto?: true;
}

export interface Viewer {
  id: string;
  username: string;
  avatar: string;
  /** Totals shown on the profile; null when Instagram does not return them. */
  followerCount: number | null;
  followingCount: number | null;
}

export interface ProfileDetails {
  posts: number;
  followers: number;
  following: number;
  hasBio: boolean;
}

export type ListKind = 'followers' | 'following';

export interface Page {
  accounts: Account[];
  cursor: string | null;
}

export interface Friendship {
  following: boolean;
  followedBy: boolean;
}

export interface Gateway {
  viewer(): Promise<Viewer>;
  page(viewerId: string, kind: ListKind, cursor: string | null): Promise<Page>;
  /** Which of these accounts follow the viewer right now. */
  followedBy(viewerId: string, accountIds: string[]): Promise<Set<string>>;
  /** Looks the account up in the viewer's own followers, like the search box in that list. Null when unsettled. */
  searchFollower(viewerId: string, account: Account): Promise<boolean | null>;
  friendship(viewerId: string, accountId: string): Promise<Friendship>;
  profile(viewerId: string, username: string): Promise<ProfileDetails>;
  unfollow(viewerId: string, accountId: string): Promise<void>;
}

export interface Scan {
  viewer: Viewer;
  followers: Account[];
  following: Account[];
  finishedAt: number;
  /** False when a list came back clearly shorter than the profile total. */
  complete: boolean;
  /** Accounts Instagram confirmed, one by one, that do not follow the viewer. */
  notFollowing?: string[];
  /** Followers of an earlier scan that are absent now and still need confirmation. */
  missing?: Account[];
}

export interface LostFollower {
  account: Account;
  noticedAt: number;
}

export type Sleep = (ms: number, signal: AbortSignal) => Promise<void>;
