# Kazoo — Rules

The engine (`packages/engine/src/kazoo/rules.ts`) implements exactly this.

## Goal
Have the **fewest points**. A–10 = 1–10, J = 11, Q = 12, **red K = 0**, **black K = 13**.

## Setup
- 2–8 players. The host picks 1–3 standard 52-card decks (no jokers).
- Each player is dealt **4 cards face down**. One card is turned **face up** to start the used pile.
- Each player picks **2 of their own cards to look at once**, then must remember them.

## Your turn (choose one)
1. **Draw** from the deck and look at it, then either
   - **replace** one of your cards with it (the replaced card goes face up on the used pile), or
   - **play it** directly onto the used pile. If it's a power card, use its power.
2. **Take the face-up card** and replace one of your cards with it. Everyone saw it.
3. **Call "Kazoo"** (see End of round).

## Powers (only when a card drawn from the deck is played directly)
| Card | Power |
|---|---|
| 7, 8 | Look at one of your own cards |
| 9, 10 | Look at one opponent's card |
| J | Optionally swap one of your cards with one opponent's card, blind |
| Q | Look at one of your cards, then look at one opponent's card, then optionally swap any of your cards with any opponent's card (the swap doesn't have to involve the cards you looked at) |
| K | No power |

Each step can be skipped. Cards you look at are shown briefly, then hidden again.

## Matching (any time, by anyone, out of turn)
- When a card lands face up on the used pile, anyone can throw a card of the **same rank** onto it. The card can be their own or an opponent's. Red and black kings match each other.
- **Matching window:** stays open from when a card lands on the pile until the **next player starts their turn** (draws, or calls Kazoo). Taking the face-up card opens a new window on the card thrown out. After the final turn of a round, the window is the 3-second last chance.
- You can throw as many as you like, from as many players as you like. Three 6s can all go onto a 6.
- **Matching an opponent's card:** after it goes onto the pile, you give that opponent one of your cards. You choose which one, but you can't look at it. It goes into their empty spot.
- **Wrong match:** the card is shown to everyone and goes back where it was. The person who tried takes **1 penalty card** from the deck, face down and unseen.
- Powers don't trigger on matched cards.

## End of round
- On your turn, instead of acting, you can call **Kazoo**. Every other player gets **one more turn**, then all cards are revealed.
- If your turn comes and you have **no cards**, it's an automatic Kazoo.
- The caller's cards are **not** locked. Others can still swap or match them, and the caller can still match (the caller just gets no more turns).
- After the last turn there's a **3-second last-chance window** for matches before cards are revealed.

## Scoring
- Let *c* be the caller's hand total.
- **Caller has strictly the lowest total:** the caller scores 0, and everyone else scores (their total − *c*).
- **Someone ties or beats the caller:** the caller scores **+25**, and everyone else still scores (their total − *c*), which can be negative.
- **If the deck runs out:** the used pile is shuffled into a new deck, leaving its top card face up.

## Game end
- The host chooses the **number of rounds** (1–20, default 5). After the last round, the **lowest total wins**. Ties share the win.
- The starting player rotates each round.
