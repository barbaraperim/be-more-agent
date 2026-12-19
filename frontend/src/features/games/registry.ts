import type { GameDefinition } from './core/types';

/**
 * All games BMO can open, keyed by the `gameId` used in `open_game` events.
 * To add a game: create its scene(s) under `scenes/`, then add an entry here.
 */
export const games: Record<string, GameDefinition> = {
  overworld: {
    title: 'Be More Affection',
    // The first scene starts; the others are maps reached through doors.
    loadScenes: async () => {
      const [
        { TitleScene },
        { OverworldScene },
        { LuisApartmentScene },
        { BabiApartmentScene },
        { UbaTavernaScene },
        { PeruvianRestaurantScene },
        { UnespLibraryScene },
        { LibraryDungeonScene },
        { CookingScene },
        { RhythmScene },
        { ImpostorScene },
        { LichBossScene },
        { FinalMessageScene },
        { TheatreScene },
        { TransitJourneyScene },
      ] = await Promise.all([
        import('./scenes/TitleScene'),
        import('./scenes/OverworldScene'),
        import('./scenes/LuisApartmentScene'),
        import('./scenes/BabiApartmentScene'),
        import('./scenes/UbaTavernaScene'),
        import('./scenes/PeruvianRestaurantScene'),
        import('./scenes/UnespLibraryScene'),
        import('./scenes/LibraryDungeonScene'),
        import('./scenes/CookingScene'),
        import('./scenes/RhythmScene'),
        import('./scenes/ImpostorScene'),
        import('./scenes/LichBossScene'),
        import('./scenes/FinalMessageScene'),
        import('./scenes/TheatreScene'),
        import('./scenes/TransitJourneyScene'),
      ]);
      // The title screen starts first (Continuar / Nova aventura...); `?map=` skips it.
      return [
        TitleScene,
        OverworldScene,
        LuisApartmentScene,
        BabiApartmentScene,
        UbaTavernaScene,
        PeruvianRestaurantScene,
        UnespLibraryScene,
        LibraryDungeonScene,
        CookingScene,
        RhythmScene,
        ImpostorScene,
        LichBossScene,
        FinalMessageScene,
        TheatreScene,
        TransitJourneyScene,
      ];
    },
    handlesBackButton: true,
    persistent: true,
  },
  demo: {
    title: 'Demo do Tiled',
    loadScenes: async () => [(await import('./scenes/DemoScene')).DemoScene],
  },
  // Dev-only sprite viewer (all characters, outfits and accessories).
  ...(import.meta.env.DEV
    ? {
        characters: {
          title: 'Prévia dos personagens',
          loadScenes: async () => [
            (await import('./scenes/CharacterPreviewScene')).CharacterPreviewScene,
          ],
        },
      }
    : {}),
};
