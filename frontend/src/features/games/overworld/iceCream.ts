/**
 * The ice cream cart near the UBA Taverna (overworld). Talking to the vendor (or the cart):
 *
 * - he asks "O sorvete de flocos de sempre, guerreiro Luís?";
 * - when Princess Babi is with Luís, he adds "Para combinar com as pintinhas do rosto dela."
 *   and "Não Trocaria um Sorvete de Flocos Por Você" (Soulstripper) starts playing.
 *
 * Every cart in the town has its vendor (`carts`). After the talk, Luís walks around with a
 * flocos cone in his hand for a while (`coneMs`).
 *
 * The song is the owner's local file and appears ONLY here (it is not a record, not in the
 * rhythm game). It keeps playing while Luís stays around the cart and fades out when he walks
 * away or leaves the map. Commercial songs stay local (personal/music/ is git-ignored), so
 * on the public site the moment happens without music.
 */
export const ICE_CREAM = {
  /**
   * The carts (top-left tile of the 2×2 cart drawn by world.py `ice_cream_cart`). The vendor
   * stands beside each one: on its right, or on its left when that tile is blocked.
   */
  carts: [
    { x: 97, y: 171 }, // near the UBA
    { x: 82, y: 40 }, // in the Villa Borghese
  ],
  /** How long Luís keeps the cone before it is gone (eaten). */
  coneMs: 90_000,
  /** The UBA cart's Tiled interaction and the vendor's character id. */
  cartInteraction: 'sorvete_cart',
  vendorId: 'sorveteiro',
  vendorName: 'Sorveteiro',
  greeting: 'O sorvete de flocos de sempre, guerreiro Luís?',
  withBabi: 'Para combinar com as pintinhas do rosto dela.',
  song: {
    url: 'personal/music/sorvete-de-flocos.mp3',
    title: 'Não Trocaria um Sorvete de Flocos Por Você',
    artist: 'Soulstripper',
  },
  nowPlaying: 'Tocando',
  /** Babi counts as "with Luís" within this distance (px). */
  togetherPx: 64,
  /** The song fades out beyond this distance from the cart (px). */
  hearingPx: 160,
  fadeMs: 1500,
} as const;
