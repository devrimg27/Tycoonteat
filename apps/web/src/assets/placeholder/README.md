# Placeholder art

Every image the web client shows comes from this folder. All files are temporary placeholders
drawn as simple shapes; real art replaces them by swapping files with the same names and sizes
(or, for the `.ts` data modules, the same exported names).

| File                   | Size                      | Used for                                                                                                 |
| ---------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------- |
| `icons/*.svg`          | 24×24, single colour      | Navigation, top bar, plot facts, inbox, project designer and site events. CSS masks (text colour).       |
| `container-office.svg` | 120×64                    | Starting office on Şehrim and Şirketim                                                                   |
| `istanbul-map.ts`      | 640×260 drawing (cropped) | Istanbul map: shores, bridges, metro line, district shapes, accent colours, plot pin and crane positions |

Drawn in code (no file yet; to be replaced by sprites in Part 7): owner portraits
(`components/OwnerAvatar.tsx`), project buildings (`components/BuildingArt.tsx`).
