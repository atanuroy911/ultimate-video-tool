# Style inventory (PLAN-STYLES S0, 2026-12-05)

What each style and video kind renders today, measured from the data in the repository. The table comes from
`scripts/dev/style_inventory.py`; run it again when the styles change. S2 checks the "Needs" column by hand.

## Summary

- **66 film styles**, adapted from lemo-opuscar. Each is a theme (palette, typeface, picture mode) plus a bible the director gets as four lines
  per section (`vt/styles.py brief`). **None has its signature moves in the renderer.** Choosing one changes colours, type and the
  director's instructions, not how things move.
- **Pictures:** 50 of 66 themes draw their pictures as emoji (the default picture mode) and 16 as line drawings. So "Glass Product Render"
  or "Ukiyo-e" shows emoji today, which is the clearest gap between the style and what is drawn.
- **The bibles are uneven:** 30 of 66 have no "essence" (the import missed that section), and 4 have no signature moves, no motion, or no sound.
  S2 writes every bible again in our own words anyway (licence, PLAN-STYLES section 3).
- **Moves:** the 124 shotcraft cards map onto **62 runtime recipes** (`vt/compose/motion.py`, `renderer/runtime/vt-motion.js`). Code
  chooses them per element, not the director. S3 hands the choice to the director (AI directs, no static rules).
- **The 8 video kinds** each have their own renderer part and are complete:

| Kind | Renderer | Planner |
|---|---|---|
| Pictures (explainer) | `vt.js`, `vt-media.js` | `vt/director` archetypes |
| Infographic | `vt-info.js`, `vt-diagrams.js` | infographic script kind |
| Stick figures | `vt-stick.js` | stick script kind |
| Cartoon | `vt-cartoon.js` (cartoon-studio parts) | cartoon script kind |
| Story | `vt-story.js`, `vt-world.js` | story script kind |
| Emoji | `vt.js` | emoji script kind |
| Mixed | all of the above | mixed |
| Reel | `vt/reel` | reel director |

## First eight styles for S2

Chosen because many people would use them (news, data, teaching, product), and because together they need the widest set of new moves:
Caption News, Data Storytelling (dataviz), Chalkboard, Glass Product, Living Screencast, Kino Montage, Ink Wash, Cel Anime 80s.

## Every style

Groups: Evidence Films 8, Edit & Documentary 8, Hand-drawn & Painting 8, Information & Keynote 8, Graphic & Type 7, Materials & 3D 7, Print & Printmaking 6, Cartoon & Anime 4, Games 4, East Asian Traditions 4, Cinema & Eras 2
Needs (from each bible's materials, by keyword, to be checked by hand in S2): footage or photos 12, pictures engine 4, screen recording 1

| Style | Group | Made for | Picture mode (theme) | Signature moves in the bible | Needs |
|---|---|---|---|---|---|
| Archive Light Table (`archive-lighttable`) | Evidence Films | Brand history, Archive stories, Museums | emoji | 6 | footage or photos |
| Art Deco (`art-deco`) | Graphic & Type | Luxury & hospitality, Galas, Invitations | emoji | 7 | voice only |
| ASCII / CRT Terminal (`ascii-crt`) | Graphic & Type | Developer tools, Sci-fi, Tech brands | line | 6 | voice only |
| Liminal Found Footage (`backrooms`) | Cinema & Eras | Horror, Mystery & ARG, Game teasers | emoji | 6 | voice only |
| Blueprint (`blueprint`) | Graphic & Type | Engineering, Hardware launches, Tech explainers | line | 7 | voice only |
| Brick Toy (`brick-toy`) | Materials & 3D | Toys & kids, Product builds, Space | emoji | 6 | footage or photos |
| Engineering Briefing Board (`briefing-board`) | Evidence Films | Engineering, Option comparisons, Briefings | emoji | 9 | footage or photos |
| Caption News (`caption-news`) | Edit & Documentary | Social news, Report explainers, Data shorts | emoji | 0 | footage or photos |
| 80s Cel Anime (`cel-anime-80s`) | Cartoon & Anime | Music videos, Game trailers, Nostalgia | emoji | 8 | voice only |
| Chalkboard (`chalkboard`) | Hand-drawn & Painting | Word origins, Myth-busting, Lessons | line | 7 | voice only |
| Circuit Board (`circuit-board`) | Information & Keynote | Energy, Supply chains, Devices | emoji | 7 | voice only |
| Time-lapse Symphony (`city-symphony`) | Edit & Documentary | City films, Music montages, Openers | emoji | 12 | footage or photos, pictures engine |
| Live Countdown Split-screen (`countdown`) | Edit & Documentary | Launches, Countdowns, Live events | emoji | 10 | footage or photos |
| Crayon Picture Book (`crayon-book`) | Hand-drawn & Painting | Picture books, Bedtime stories, Kids' learning | emoji | 6 | voice only |
| Dark Tech Keynote (`dark-keynote`) | Information & Keynote | Product launches, SaaS, Keynotes | emoji | 8 | voice only |
| Data Physicalization (`data-physical`) | Evidence Films | Annual reports, Investor decks, Energy data | emoji | 5 | voice only |
| Data Storytelling (`dataviz`) | Information & Keynote | Data journalism, Reports, Climate & science | emoji | 7 | voice only |
| Desktop Flythrough (`desktop-flythrough`) | Materials & 3D | App explainers, Workflows, Products | emoji | 9 | voice only |
| Copperplate Engraving (`engraving`) | Print & Printmaking | Museum labels, Science explainers, Brand heritage | line | 8 | voice only |
| Game Show Flat (`game-show`) | Games | Tech timelines, Year in review, Variety shows | emoji | 8 | voice only |
| Glass Product Render (`glass-product`) | Materials & 3D | Product launches, Consumer tech, Beauty | emoji | 7 | voice only |
| Halftone Dossier (`halftone-dossier`) | Print & Printmaking | Humour, Pet content, Social shorts | emoji | 7 | voice only |
| HD-2D (`hd-2d`) | Games | Game trailers, Fantasy, Story films | emoji | 6 | voice only |
| Sci-fi Hologram HUD (`hologram-hud`) | Information & Keynote | Spec walkthroughs, Launch videos, Trade shows | emoji | 7 | voice only |
| Impasto Oil Painting (`impasto`) | Hand-drawn & Painting | Music videos, Art & culture, Emotional ads | emoji | 6 | voice only |
| Chinese Ink Wash (`ink-wash`) | Hand-drawn & Painting | Wuxia, Cultural brands, Poetry | line | 7 | voice only |
| Isometric Infographic (`iso-infographic`) | Information & Keynote | Process explainers, Supply chains, Annual reports | emoji | 7 | voice only |
| Isometric Picture Book (`isometric-picture-book`) | Information & Keynote | Everyday rules, Queues, Comparisons | emoji | 9 | voice only |
| Constructivist Montage (`kino-montage`) | Edit & Documentary | Industry histories, Milestones, Collective effort | emoji | 0 | footage or photos |
| LiDAR Survey (`lidar-survey`) | Evidence Films | Heritage, Environment, Site surveys | emoji | 6 | voice only |
| Living Screencast (`living-screencast`) | Information & Keynote | Product tutorials, Feature launches, Onboarding | emoji | 9 | screen recording |
| Low-poly Isometric Island (`lowpoly-island`) | Materials & 3D | Game trailers, World building, Calm content | emoji | 6 | voice only |
| Memphis Diorama (`memphis-diorama`) | Materials & 3D | Web heroes, Ambient loops, Seasons | emoji | 6 | voice only |
| Microgame Frenzy (`microgame`) | Games | Game trailers, Onboarding, Social shorts | emoji | 7 | voice only |
| Microscope Story (`microscope`) | Evidence Films | Biomedicine, Materials science, Skincare science | emoji | 5 | pictures engine |
| Mid-century Cartoon (`midcentury-toon`) | Cartoon & Anime | Set-up guides, Help centres, How-to | emoji | 5 | voice only |
| Broadcast News Package (`news-package`) | Edit & Documentary | News round-ups, Bulletins, Market updates | emoji | 0 | footage or photos |
| 1920s Newsreel (`newsreel`) | Edit & Documentary | History stories, Fads & eras, Anniversaries | line | 9 | footage or photos |
| One-line Drawing (`one-line`) | Hand-drawn & Painting | Brand stories, Life milestones, Minimal ads | line | 7 | voice only |
| Paper-cut Lightbox (`paper-lantern`) | East Asian Traditions | Journeys and travel, Farewells and anniversaries, Places and their stories | emoji | 7 | voice only |
| Paper Pop-up Book (`paper-popup`) | Materials & 3D | Children's books, Game trailers, Story films | emoji | 7 | voice only |
| Red Paper-cut (`papercut-red`) | East Asian Traditions | Lunar New Year, Festive greetings, Folk tales | emoji | 6 | voice only |
| Pictogram Motion (`pictogram-motion`) | Graphic & Type | Public services and city stories, Brand and event identity films, Explainers told through signs and objects | line | 7 | voice only |
| 16-bit Pixel RPG (`pixel-rpg`) | Games | Game trailers, Recaps, Nostalgia | emoji | 7 | voice only |
| Printed Long Take (`printed-long-take`) | Print & Printmaking | Journeys, Wildlife, Landscapes | emoji | 6 | voice only |
| Risograph Print (`risograph`) | Print & Printmaking | Indie brands, Zines, Lifestyle | emoji | 8 | voice only |
| 1930s Rubber Hose Cartoon (`rubber-hose`) | Cartoon & Anime | Food & drink, Retro ads, Kids | emoji | 7 | voice only |
| Satellite Briefing (`satellite-briefing`) | Evidence Films | Climate, News explainers, Geography | emoji | 6 | pictures engine |
| Sci-Fi Sitcom Toon (`scifi-toon`) | Cartoon & Anime | Comedy, Tech brands, Social shorts | emoji | 7 | voice only |
| Shadow Puppetry (`shadow-puppet`) | East Asian Traditions | Myths & folklore, Heritage, Festivals | line | 7 | voice only |
| 1920s Silent Film (`silent-film`) | Cinema & Eras | Comedy, Retro brands, Silent storytelling | line | 7 | footage or photos |
| Silkscreen Travel Poster (`silkscreen-poster`) | Print & Printmaking | Destination guides, Tourism, Event posters | emoji | 7 | voice only |
| 60s Spy Title Sequence (`spy-titles`) | Graphic & Type | Title sequences, Event openers, Trailers | emoji | 7 | voice only |
| Stained Glass (`stained-glass`) | Graphic & Type | Legends, Heritage, Holiday stories | emoji | 5 | voice only |
| Swiss Motion Graphics (`swiss-motion`) | Graphic & Type | Brand identity, Events, Design education | line | 7 | voice only |
| Exploded Teardown (`teardown`) | Evidence Films | Hardware launches, Product pages, Spec explainers | emoji | 6 | voice only |
| Sports Telestrator (`telestrator`) | Edit & Documentary | Sports analysis, Match recaps, Coaching | line | 0 | footage or photos |
| Tilt-Shift Miniature (`tilt-shift`) | Materials & 3D | City promos, Real estate, Transport | emoji | 6 | voice only |
| Transit Map (`transit-map`) | Information & Keynote | Transport, Growth over time, Networks | line | 8 | voice only |
| Ukiyo-e (`ukiyoe`) | East Asian Traditions | Travel, Japanese culture, Poetry | emoji | 7 | voice only |
| Urban Sketch · Pen & Wash (`urban-sketch`) | Hand-drawn & Painting | City & travel, Architecture, Lifestyle brands | line | 5 | voice only |
| Visual Investigation (`visual-investigation`) | Edit & Documentary | Reconstructions, Fact-checks, Incident reports | emoji | 12 | footage or photos |
| Watercolor Brush (`watercolor`) | Hand-drawn & Painting | Nature documentary, Travel, Science explainers | emoji | 7 | pictures engine |
| Projection on White Model (`white-model`) | Evidence Films | Urban planning, Exhibitions, City data | emoji | 7 | voice only |
| Whiteboard Explainer (`whiteboard`) | Hand-drawn & Painting | Explainers, Online courses, Science | line | 7 | voice only |
| Woodcut Print (`woodcut`) | Print & Printmaking | Folk tales, Craft brands, Book trailers | line | 7 | voice only |
