# 健忘松鼠的保險箱 (forgetful squirrel's safe) - agreed mechanism, 2026-12-25

> 這是動工前的機構規格。完成版比這裡高約 10 mm，匯流口、尾巴舌板、小閘門也改過；確切形狀以 `../cad/` 為準。
Units mm. X right, Y back, FRONT is -Y, Z up, z=0 table. FDM PLA, 0.4 nozzle, 0.2 layers, NO supports, no glue, no hardware except 4 glass marbles 16 mm. Bed 180x180 must do.
Look: a squat square tree stump (bark flutes outside, growth rings on the lid), four mushroom caps as dials, a four-leaf clover with a tulip in the middle, a leaf shutter in front, a curled squirrel tail as the key, a small arched door (drawer) on the left. Same family as 樹洞郵局.
How it plays: each dial is a bowl with 6 cups; one 16 mm marble lies in one cup = hidden symbol. Turn the box over, shake, set down: the marble falls in a random cup. Set four caps, put 1-4 balls (10 mm) in the clover, twist it 45 deg: a ball over the marble's cup is thrown sideways and drops through the NEXT cup = HIT; over an empty cup it falls straight down a tube = MISS. Hits line up in the gauge behind the leaf; misses wait behind the leaf at the lower exit. Lift the leaf: misses roll into the front tray and the gauge shows 0-4. Push the tail: only a row of four is long enough to push the drawer out on the left. Pull the tail: hits roll into the tray too. A ball dropped into the tulip's centre hole is always a hit (that is how the easy levels work).

## Proven top-half geometry - do not change these numbers (0 false readings in simulation)
Dial axes (+-28.6, +-28.6). F = 43.0 = plane the dials' undersides rest on. Local z below is z-F.
f = direction from a dial's axis to the box centre (225, 315, 45, 135 deg for dials 1 (+,+), 2 (-,+), 3 (-,-), 4 (+,-)). C4 symmetric about Z.
DIAL (x4, identical): cup ring radius R=18, six cups at 60 deg. Cup: through hole r=7.0 from underside to local z 4.8, then 45 deg flare to r=8.5 (z 6.3), then straight r=8.5 upward, and open outward (slot 17 wide from the cup centre out to the wall). Top surface between cups is a cone: z = 10.17 - (r-18)*tan(8deg), so ridges between cups end in near-knife edges (nothing can rest there). Bowl wall r 26.8..28.4, from the plate up to local z 26.6. Centre shaft r=9.2 from plate up to local z 26.6 (shoulder), then r=7.6 through the lid, then a hex (AF 12) above the lid to carry the cap. Axial play 3.8 up to the lid.
 Underside: blind pivot hole r=3.8 and six 45 deg V-notches between r 3.4 and 7.5, 2.6 deep, mating the crown; in a detent the cups stand at f+6+60k deg.
LID: underside at local 30.4 (z 73.4), 4 thick, top z 77.4. Shaft holes r=7.95. One drop hole d=11.4 per dial at radius 18 from the dial's axis, direction f (world (+-15.87, +-15.87), 22.45 from the box centre). FIVE blind dimples d=11.4, 2.6 deep, in the underside at f+60k (k=1..5), radius 18: they make all six directions alike, so codes are fair. Centre hole d=15.6.
CLOVER: covers all drop holes at rest. Four ball holes d=11.4 at radius 22.45, at 0/90/180/270 deg at rest; turned 45 deg COUNTER-CLOCKWISE seen from above they stand over the drop holes. Solid disc r<=29.2, top of the ball holes at lid top + 9 (balls stick out ~1). Stops at both ends of the 45 deg (e.g. pins on the lid in arc grooves under the clover). Hollow stub OD 15 / ID 11.4 goes through the lid, held from below by a C-clip in a groove (the box is turned upside down and shaken). Tulip grip in the middle, 11.4 bore right through (free-hit hole).
CAPS (x4): mushroom r~16.5, hex socket, underside at least lid top + 11.2 (clover and balls pass below). Six symbols on top (acorn, leaf, mushroom, moon, paw, rabbit), one of them exactly at the outer corner direction (f+180) in every detent, where the lid has a raised pointer. Any of six ways round on the hex is fine. Four caps, four colours: red, mustard, teal, plum. Must not fall off when shaken upside down.

## Where balls go below the dials (world x,y)
MISS tubes, ID 15, straight down at: (17.27,14.61) (-14.61,17.27) (-17.27,-14.61) (14.61,-17.27).
HIT drops (every hit in simulation): (10.82,31.42) (-31.42,10.82) (-10.82,-31.42) (31.42,-10.82), hole d>=15. Rare second way: (35.05,11.8) (-11.8,35.05) (-35.05,-11.8) (11.8,-35.05), also open to the hit channel. All other cup positions stand over a flat surface at z = F-0.5 (a stray ball just rides along and comes out later).

## TRAY (one block, printed flat on its underside z~17, top at F-0.5, with four crowns)
Crown at each dial axis: pin r=3.4 x 4 high, six 45 deg ridges r 3.4..7.5, 2.6 high.
HIT channels: open-top half pipes r 5.8 (ball r 5). Floor heights: centre (0,0) z 26.4. Right arm: (0,0)->(22,-1) z 29.5, then branches to (31.42,-10.82) z<=31.4 and (35.05,11.8) z<=32.0. Back and left arms the same by symmetry. Front: ramp (0,0) z 26.4 -> (0,-46) z 19.6; front drops branch into it: (-10.82,-31.42) z 27 -> (0,-38); (11.8,-35.05) z 27 -> (0,-42). Ball under a dial needs 10.7 clear height.
MISS tunnels run under the tray (cut into its underside where needed), 13+ wide, 10.7+ clear above their floor.
Plan must stay clear of the drawer zone (x<-8 and y<-35) and of the corner screw posts. Keep it light.

## BASE (stump, walls to z 73.4, footprint half-size 60.4, front trough out to y~-80)
MISS floor (half pipes r 5.8): (+-16,24) z 17.0 -> (+-16,-12) z 11.8 -> (0,-32) z 8.0 -> out of the front wall at (0,-60.4) z 3.4, opening 13 wide.
GAUGE: channel along X at y=-52, 11 wide, floor z(x) = 19.0 - 0.125*(x+7), from x=-7 to the right wall; roof so a pushed row cannot buckle upward; hits enter from the tray ramp at x=0 (-6.5..6.5). Balls rest at x = 11.5, 21.5, 31.5, 41.5 (first hit at 41.5 against the key's tip at x=46.5). Front wall: one small arched window per ball (<= 8 opening) with 1 2 3 4 marked.
DRAIN: x 47.5..58.5, channel open to the front, floor falls forward into the trough.
KEY (tail): bar ~9.4 square with rounded edges in the gauge channel, along its 7.1 deg slope, through the right wall. Rest: tip at x=46.5. Push 23: tip at 23.5 (hard stop). Pull 12.5: tip at 59 (soft stop), drain opens. Must stay put when shaken upside down (friction nub).
 Four balls: the row reaches the drawer after 13.5 and pushes it 9.5. Three balls: 0.5 short. This is the lock - check it.
DRAWER: x -60.4..-7.5, y -57..-35.5, z 3..36, arched top, rear face is what the balls push (ball centre z ~23.4, y -52). Flush front with no grip, small click so it does not slide out when shaken. Room for a rolled paper strip or a sweet. Roof over it in the base (contents must not reach the dials), its top at F-0.5.
LEAF: plate sliding up and down in rails on the front, x -12..51, z 3.5..38 at rest; covers the miss exit and the gauge windows; lifts ~33 and parks with a small click; the lid closes the rails at the top so it is captive.
TROUGH: open tray in front, concave floor falling to about x=0, balls easy to pick up.
SCREWS: four printed screws at (+-54,+-54) with acorn heads, coarse thread, hold the lid down (box is shaken upside down).
Marbles and balls must not be able to get out except through the front.

## Safety to design in
Child present: 10 mm balls, 16 mm marbles, caps = choking hazard under 3; 8+. Put a short warning on the underside (as on 樹洞郵局: 8+ / 小球勿入口 / 幼兒勿玩). Round all edges, no pinching at the drawer.
