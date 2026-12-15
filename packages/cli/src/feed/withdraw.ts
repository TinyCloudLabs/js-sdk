import { publishFeedCard } from "@tinycloud/sdk-services/feed";
import type { FeedCard, FeedDatabase, FeedReadDatabase } from "@tinycloud/sdk-services/feed";
import { ExitCode } from "../config/constants.js";
import { CLIError, cliErrorFromService } from "../output/errors.js";

export interface WithdrawnFeedCard {
  cardId: string;
  /** The revision that carries the withdrawal (the card's own revision when it was already withdrawn). */
  revision: number;
  issuanceId: string;
  withdrawnAt: string;
  /** True when the card was already withdrawn: nothing was written. */
  alreadyWithdrawn: boolean;
}

/** Like listFeedCards, the last publication wins even when revision numbers arrive out of order.
 * Both withdraw and --supersedes require an exact ID, never a short reference. */
export async function latestPublishedCard(output: FeedReadDatabase, cardId: string): Promise<FeedCard | undefined> {
  const result = await output.query<unknown>(
    "SELECT revision, issuance_id, card_json FROM feed_cards WHERE card_id = ? ORDER BY sequence DESC LIMIT 1",
    [cardId],
  );
  if (!result.ok) throw cliErrorFromService(result.error);
  const row = result.data.rows[0];
  if (!row) return undefined;
  let card: FeedCard;
  try {
    card = JSON.parse(String(row[2]));
  } catch {
    throw new CLIError("INVALID_INPUT", "Feed record contains invalid JSON");
  }
  if (card?.cardId !== cardId || card.revision !== row[0] || card.issuanceId !== row[1]) {
    throw new CLIError("INVALID_INPUT", "Stored card identity does not match its key");
  }
  return card;
}

function withdrawal(card: FeedCard): { at: string } | undefined {
  const withdrawn = card.payload?.withdrawn;
  if (withdrawn === null || typeof withdrawn !== "object") return undefined;
  const { at } = withdrawn as { at?: unknown };
  return typeof at === "string" ? { at } : undefined;
}

/** How far back `payload.expiresAt` is set, so a viewer's slow clock cannot show a withdrawn card as live. */
const EXPIRY_SKEW_MS = 5 * 60_000;

/**
 * Withdraw a published card. The Feed keeps every revision and shows the newest one per card ID, so a withdrawal is a
 * new revision of the same card: Home no longer asks for an answer (`needsResponse: false`) and the card is expired
 * (`payload.expiresAt`, a few minutes back so a viewer whose clock runs slow still sees it expired), which moves it from
 * the live feed to Expired. Earlier revisions stay readable, and an answer already on its way to an earlier revision is
 * still stored against that revision. Nothing is deleted. Withdrawing a card that is already withdrawn writes nothing.
 */
export async function withdrawFeedCard(
  output: FeedDatabase,
  cardId: string,
  options: { now?: Date; supersededBy?: string } = {},
): Promise<WithdrawnFeedCard> {
  const latest = await latestPublishedCard(output, cardId);
  if (!latest) throw new CLIError("NOT_FOUND", `No published card has the ID ${JSON.stringify(cardId)}`, ExitCode.NOT_FOUND);
  const earlier = withdrawal(latest);
  if (earlier) {
    return { cardId, revision: latest.revision, issuanceId: latest.issuanceId, withdrawnAt: earlier.at, alreadyWithdrawn: true };
  }
  const at = (options.now ?? new Date()).toISOString();
  const withdrawn: FeedCard = {
    ...latest,
    revision: latest.revision + 1,
    // Fixed from the card it replaces, so a retry that lost its reply finds the withdrawal instead of adding a second.
    issuanceId: `${latest.issuanceId}-withdrawn`,
    needsResponse: false,
    createdAt: at,
    payload: {
      ...latest.payload,
      expiresAt: new Date(Date.parse(at) - EXPIRY_SKEW_MS).toISOString(),
      withdrawn: { at, ...(options.supersededBy === undefined ? {} : { supersededBy: options.supersededBy }) },
    },
  };
  const published = await publishFeedCard(output, withdrawn);
  if (!published.ok) throw cliErrorFromService(published.error);
  return { cardId, revision: withdrawn.revision, issuanceId: withdrawn.issuanceId, withdrawnAt: at, alreadyWithdrawn: false };
}
