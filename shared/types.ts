export type Phase = 'draft' | 'scheduled' | 'open' | 'closed';

export interface Candidate {
  id: number;
  name: string;
  manifesto: string;
  hasPhoto: boolean;
}

export interface Position {
  id: number;
  title: string;
  candidates: Candidate[];
}

export interface ElectionSummary {
  id: number;
  title: string;
  opensAt: string;
  closesAt: string;
  phase: Phase;
  voters: number;
  voted: number;
}

export interface Voter {
  id: number;
  name: string;
  phone: string;
  hasCode: boolean;
  /** Null once used, once voting closes, or if it cannot be shown. */
  code: string | null;
  /** The admin who last sent the current code. */
  sentBy: string | null;
  hasVoted: boolean;
}

export interface ElectionDetail extends ElectionSummary {
  positions: Position[];
  voterList: Voter[];
}

export interface AuditEntry {
  id: number;
  admin: string;
  action: string;
  detail: string;
  createdAt: string;
}

/**
 * elected  - clear winner
 * rejected - sole candidate without more Yes than No votes
 * tie      - two or more candidates share the top count
 * none     - nobody received a vote
 */
export type Outcome = 'elected' | 'rejected' | 'tie' | 'none';

export interface PositionResult {
  id: number;
  title: string;
  outcome: Outcome;
  winnerIds: number[];
  candidates: (Candidate & { votes: number })[];
  /** Only set when there was a single candidate and voters chose Yes or No. */
  against: number | null;
  abstained: number;
}

export interface Results {
  voters: number;
  voted: number;
  /** Codes replaced after the ballot was locked. Shown for transparency. */
  codesReissued: number;
  /** Members added after the ballot was locked. Shown for transparency. */
  membersAdded: number;
  positions: PositionResult[];
}

/** One answer per position. candidateId is null only when abstaining. */
export interface Choice {
  positionId: number;
  choice: 'for' | 'against' | 'abstain';
  candidateId: number | null;
}

export interface VoterView {
  voterName: string;
  hasVoted: boolean;
  election: Omit<ElectionSummary, 'voters' | 'voted'>;
  /** Present only while voting is open and this person has not voted. */
  positions?: Position[];
  /** Present only once voting has closed. */
  results?: Results;
}
