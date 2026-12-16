export interface ChangelogEntry {
  version: string
  title: string
  highlights: string[]
}

/** Newest first. Add a new entry here whenever package.json's version is bumped — VersionBadge/Changelog render straight from this list, so a future release just means a new entry at the top. */
export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '0.25.3',
    title: 'Your music, actually playing',
    highlights: [
      'Fixed music and sounds you added on another computer showing in the list but playing silently: if a song’s file isn’t on this computer, it’s downloaded from your account again'
    ]
  },
  {
    version: '0.25.2',
    title: 'Easier on touch, and music that follows you',
    highlights: [
      'On a tablet, two fingers zoom and pan the canvas wherever they land, even over a box, so a tool zoomed in to fill the screen never traps you',
      'Double-tap a box’s title bar on a touch screen to zoom to fit it; double-tap again to see everything',
      'On a phone, the presenter sits above the scene instead of covering its top, with its music in one row you can scroll',
      'Music and sounds you add on one computer now turn up on your others while they’re open: the app checks again when you come back to it, and every few minutes'
    ]
  },
  {
    version: '0.25.1',
    title: 'Tidier scenes',
    highlights: [
      'A scene’s setup (its encounters, music and who can read it) is a small panel now, one line per encounter or song, and it folds away to a single line that says what’s set. Folded or open, every scene remembers your choice',
      'Homebrew species from your content packs show in the NPC editor and in the Codex’s NPC filter'
    ]
  },
  {
    version: '0.25.0',
    title: 'Fights that run themselves',
    highlights: [
      'Apply a roll: in the dice tray, press Apply on a damage or healing roll, then click a creature in the turn order or a token on the battle map. Full, half, double or none, and it stays picked for area spells. A hit on someone concentrating asks for their Constitution save',
      'Conditions can have a length: a number of rounds, until the end of its next turn, 1 or 10 minutes, or until the start of someone’s turn. They count down as turns go by and come off by themselves, with an Undo',
      'Spell areas on the battle map list who they cover, and Ask for saves sends the save to players inside and rolls it for monsters, with Passed or Failed for each',
      'Roll loot from the party stash: coins and a chance at magic items, scaled to the fight you just ran. Change it, drop or re-roll items, then send it to the stash',
      'NPC quick cards in the Codex: hook, voice and mannerisms, what they want, secrets, where they’re found and linked notes. [[Name]] in a note opens the card, and Fill it in lets the goblin draft one from a single line. Show to players leaves the secrets out',
      'A Session log box: each session you host is written down, with who came and as whom, the scenes shown, the fights run and everyone’s dice, plus totals across sessions. Players see the shared part and their own rolls',
      'A Random song button in the music player plays any song from any mood',
      'Fixed the dev app sometimes reloading two session files back and forth without end'
    ]
  },
  {
    version: '0.24.6',
    title: 'Made for fingers',
    highlights: [
      'Pinch to zoom and two fingers to pan on the battle map and the world map',
      'Drag notes, initiative, tabs and props by touch: hold, then move',
      'Number boxes can be cleared and take minus numbers, so reputation levels can go below zero',
      'Reputation levels can run over a range of your own, like 0 to 100, and long change lists fold away',
      'The goblin remembers your chat for each campaign and each character',
      'On iPad and iPhone the Format button stays clear of the keyboard bar, and menus that pop out aren’t cut off'
    ]
  },
  {
    version: '0.24.5',
    title: 'Classic, caught up',
    highlights: [
      'The classic layout now has Quests, Reputation, the World Map, the Session Timer and the Browser, from buttons in the top bar',
      'Players on the classic layout get handouts, new quest notices and quest rewards too',
      'Classic layout can be switched on for DM mode and player mode separately'
    ]
  },
  {
    version: '0.24.4',
    title: 'Your music, on any screen',
    highlights: [
      'Music and sounds you added on the desktop now play in the web app too',
      'Songs fade into each other on iPads and iPhones, and the volume slider works there',
      'The radial menu fits on a phone held sideways',
      'The session planner and Messages stay on screen on small windows'
    ]
  },
  {
    version: '0.24.3',
    title: 'Sync, for real this time',
    highlights: [
      'Campaigns made on the desktop now come through to the web app and back, notes, session decks and all; before, the web quietly turned them away',
      'One campaign that can’t sync no longer holds up your others or your campaign list'
    ]
  },
  {
    version: '0.24.2',
    title: 'Tidy across devices',
    highlights: [
      'Campaigns kept as files on your computer now sync their session decks, battle maps and the rest with the web app and your other devices',
      'Deleting a campaign or character on one device removes it from your others too',
      'On iPads and iPhones, zooming the canvas no longer makes the text in boxes spill out'
    ]
  },
  {
    version: '0.24.1',
    title: 'Everything where you left it',
    highlights: [
      'Session decks and the rest of a campaign now keep up between the web app and the desktop while both are open, and changes made on both are kept instead of one overwriting the other',
      'Logging in on a new device brings your characters with it, and an older copy of a sheet no longer replaces a newer one',
      'Opening Messages shows the whole conversation straight away, not just the newest message',
      'Text inside boxes on iPads and phones stays the right size when you zoom the canvas, instead of spilling out'
    ]
  },
  {
    version: '0.24.0',
    title: 'Your class features, ready to use',
    highlights: [
      'Over 60 class, subclass and species features now come with buttons, toggles and uses on the sheet: Second Wind, Action Surge, Lay on Hands, Wild Shape, Cunning Action, Stunning Strike and many more',
      'Toggles for features like Brutal Strike, Steady Aim, Innate Sorcery, Sacred Weapon and Dragon Wings add their bonuses while switched on',
      'New choices when you level up: Blessed Strikes, Elemental Fury, Fiendish Resilience and your Goliath’s Giant Ancestry',
      'Circle of the Land druids get their Nature’s Ward resistance at level 10, and a few subclass spell lists were corrected'
    ]
  },
  {
    version: '0.23.1',
    title: 'Every session, on every device',
    highlights: [
      'Session decks, battle maps and the rest of a campaign you already had on the web and the desktop now come together, instead of one device’s copy being left behind',
      'Tapping a text box on a phone or tablet no longer zooms the web app in and pushes the top and bottom bars off screen'
    ]
  },
  {
    version: '0.23.0',
    title: 'Run your table from anywhere',
    highlights: [
      'DMs can run and host campaigns in the web app, and your campaigns follow your account between the web and the desktop',
      'Battle maps, quests, world maps, the stash and the rest of a campaign now sync between your devices, not just its notes',
      'Saved layouts follow your account, and the app reopens the campaign and character you had open last',
      'Hold right-click on the canvas for a radial menu of tools, grouped and coloured like the toolbar; a quick right-click still opens the usual menu',
      'Tablets: pinch to zoom, long-press for the radial menu, bigger handles and buttons, and a toolbar that fits upright screens',
      'Pinned tools no longer hide behind the session bar, and player sheets sit in one menu entry'
    ]
  },
  {
    version: '0.22.0',
    title: 'The goblin reads your notes',
    highlights: [
      'A goblin button on every note and session scene: it underlines what needs a look, with a fix to apply, a fight to save or a quest to add',
      'The goblin’s replies appear as it writes them, and it can draft fights, notes, quests and reputation changes for you to approve',
      'Ask the goblin for a “Previously…” recap of the last session, and roll the dice it mentions with one click',
      'Reputation trackers for standing that isn’t with a faction, and your own names for each level of standing',
      'Renaming a note asks whether to update the links to it in your other notes',
      'Two-finger panning keeps going over boxes and maps, zooming a map no longer zooms the canvas, and hover tips wait for your pointer to stop'
    ]
  },
  {
    version: '0.21.0',
    title: 'Meet the goblin',
    highlights: [
      'A goblin assistant in the canvas corner (Ctrl+G): rules, spells, monsters, your homebrew, fair fights, and a nudge when you’re stuck',
      'Players get the goblin too, for rules, quests and what to do next, without monster or plot secrets',
      'The bottom toolbar is grouped into Campaign, Table, Sound, Lookup and Social, and the dice live in Table',
      'Hover tips match your colours and font, and music, sound effects and the interface each have their own volume',
      'Small interface sounds for clicks and menus, and the planner shows the time under your pointer'
    ]
  },
  {
    version: '0.20.0',
    title: 'Your homebrew, everywhere',
    highlights: [
      'Your homebrew pack library is kept in your account: the web app has it, and so does every computer you sign in on',
      'On the web you can now import, export, edit and remove packs, and your characters use them even outside a session',
      'Fixed private notes showing twice after 0.19.2 moved them into your character, and “Note not found” when deleting the extra copy',
      'On a phone held upright, the account menu, messages and planner open below the top bar instead of being cut off'
    ]
  },
  {
    version: '0.19.2',
    title: 'Your notes, your quests',
    highlights: [
      'Private notes now live with your character, so you can write them between sessions, offline too. Ones you already have move over the next time you join the table',
      'Players can add their own quests to the Quests tab to keep track of: only you see them',
      'Drag .md or .txt files from your computer into a notes section to turn them into notes',
      'Dragging several selected notes or folders moves them all, not just the first',
      'Things made inside a collection stay in it, instead of popping out onto the canvas when it’s closed'
    ]
  },
  {
    version: '0.19.1',
    title: 'Everyone at the table sees the same thing',
    highlights: [
      'Hit points no longer flicker back and forth when the DM changes them in the fight',
      'Conditions and death saves now go both ways between the DM’s tracker and your sheet',
      'Your sheet brings its homebrew packs to the table, so the DM sees the AC, hit points and darkvision your sheet shows',
      'A dropped connection comes back by itself; when the DM’s drops, players wait a couple of minutes for them instead of being sent away',
      'Players no longer see an enemy’s health, on the map or anywhere else',
      'The DM’s fight is kept when the app closes: reopen it and the turn order, initiative and hit points are still there',
      'Joining (or coming back) mid-session brings the music, ambience, scene and fight as they are now',
      'Shields +1, +2 and +3 add their AC, and a renamed campaign shows its new name to players'
    ]
  },
  {
    version: '0.19.0',
    title: 'The 2024 rules for spells, monsters and magic items',
    highlights: [
      'Spells, monsters and magic items now follow the SRD 5.2.1 (the 2024 rules), like classes, species and feats already did: Cure Wounds heals 2d8, the goblin is a Goblin Warrior, and 20 new spells join, Sorcerous Burst and Starry Wisp among them',
      'Monster statblocks gain Bonus Actions, an Initiative line and their resistances; their attacks and damage still roll with a click',
      'Your saved encounters, characters and magic items keep working: a renamed spell, monster or item takes over from the old one, and the few the 2024 rules dropped stay, marked “(2014)”',
      'Fixed players’ hit points not updating on everyone’s initiative tracker when the DM had the Initiative box closed',
      'Notifications on iPhone: an Ask again button, and a line saying what your phone reports when they won’t turn on'
    ]
  },
  {
    version: '0.18.2',
    title: 'One app on your phone',
    highlights: [
      'The old phone viewer is gone for good: its address opens the web app',
      'If your Home Screen has the old NoteGoblin icon, remove it and add the app again from relay.notegoblin.uk/app (Share, then Add to Home Screen), then turn notifications on in Settings, Notifications. The old icon can’t show the app’s notifications',
      'On iPhone, if notifications are blocked, NoteGoblin now says where to turn them on'
    ]
  },
  {
    version: '0.18.1',
    title: 'NoteGoblin on your phone',
    highlights: [
      'The web app fits a phone: one box at a time filling the screen, the open ones as tabs along the top and your tools in a bar along the bottom',
      'Notifications come from the web app now: turn them on in Settings, Notifications, and a tap opens the app',
      'The old phone viewer is now the web app: its address takes you there, and notifications you turned on in it keep coming',
      'On a narrow screen, settings, toasts, Messages and the session planner fit too'
    ]
  },
  {
    version: '0.18.0',
    title: 'Play in your browser',
    highlights: [
      'NoteGoblin in a web browser, at relay.notegoblin.uk/app: log in with your account and play at a friend’s table without installing anything',
      'The same app as on the desktop: join a game from Friends, the party’s notes, chat, dice, initiative, the battle map, quests, handouts and the session planner',
      'Your characters are kept with your account, so the same sheets are there in the browser and in the app',
      'For players: running a campaign and hosting still need the desktop app, as do homebrew packs and your own sounds',
      'Notifications are sent more reliably'
    ]
  },
  {
    version: '0.17.4',
    title: 'Notifications on a sleeping Android phone',
    highlights: [
      'Fixed Android phones only getting notifications while the browser was open: they now arrive with the phone locked and the browser closed'
    ]
  },
  {
    version: '0.17.3',
    title: 'Notifications that say what happened',
    highlights: [
      'Phone notifications now carry a summary: the start of a message, the time a session is proposed or booked for (in your phone’s own time zone), or the quest that’s new',
      'New quests, finished and failed ones, quest rewards and handouts reach players’ phones too, when the DM is on this version',
      'Fixed notifications not reaching iPhones: Apple was turning them away'
    ]
  },
  {
    version: '0.17.2',
    title: 'Party chat on your phone',
    highlights: [
      'Party chat and whispers at the table reach your phone’s notifications now, as well as friend requests, invites, messages and the session planner. They need the DM to be on this version',
      'A second message from the same person buzzes again, instead of quietly replacing the first notification',
      'The relay is tighter: only NoteGoblin itself can send notifications and live updates to you'
    ]
  },
  {
    version: '0.17.1',
    title: 'Notifications on your phone',
    highlights: [
      'The phone viewer can send you notifications now, even with it closed: friend requests, invites, messages and the session planner. Open the viewer, tap Turn on under Notifications, and allow them',
      'On iPhone, add the viewer to your Home Screen first (Share, then Add to Home Screen) and turn them on from there',
      'Notifications say who and what, never what a message says. Logging out of the viewer turns them off on that phone'
    ]
  },
  {
    version: '0.17.0',
    title: 'A session planner',
    highlights: [
      'Session planner: a new button in the top bar, beside Messages. Plan a session, pick a few times, and your friends say yes or no to each; book the one that suits and everyone gets told',
      'Pick a campaign and its players (and whoever runs it) are asked for you, as long as they’re your friends',
      'Add the things you’ve got on to the calendar, with their times: everyone’s busy times sit side by side for a day, with the stretches when you’re all free. Friends see your times, never what they are',
      'Drag along a day to mark yourself busy or propose a session time, then drag either end to adjust it; times snap to the quarter hour',
      'None of the times suit you? Suggest your own: it shows on everyone’s calendar and they can say yes or no to it',
      'Times you’re asked about show on your calendar, booked sessions can go into Google, Outlook or Apple Calendar, and you get a reminder the day before and the hour before'
    ]
  },
  {
    version: '0.16.1',
    title: 'A quieter shared collection',
    highlights: [
      'The controls beside a shared collection’s name are small icons now, out of the way until you need them: shared, point, draw, a lock for who can edit your boxes, and delete (which still asks first). Hover any of them to see what it does'
    ]
  },
  {
    version: '0.16.0',
    title: 'Collections the whole table shares',
    highlights: [
      'Shared collections: anyone at the table, player or DM, can make one from right-click → Add, and its tile appears on everyone’s canvas. Inside it’s a collection like any other — notes, sticky notes, images, statblocks and Codex entries — except everyone sees the same boxes move and change as it happens',
      'Each box in a shared collection is its owner’s to move, change or close; everyone else sees it but can’t change it until the owner lets them (Let everyone edit mine). The DM can change anything',
      'See everyone’s cursors in a shared collection, and point or draw for the whole table (drawings fade after a few seconds)',
      'Only the tools made for sharing work inside one: notes, initiative, calendar, quests, reputation, the world map and the Codex',
      'On the battle map, everyone can point (Q) and draw (D) for the table: a pointer leaves a short trail, and drawings fade after five seconds so the map never fills up',
      'Map settings are reorganised into Grid, Lighting and sight, Players can, and Clear the map, and the DM can turn players’ pointing and drawing on or off'
    ]
  },
  {
    version: '0.15.0',
    title: 'Props, blockers, and a table that remembers who saw what',
    highlights: [
      'A Props tool on the battle map with each campaign’s own prop library: folders, search, renaming, drag props between folders, and they’re plain picture files in the campaign folder',
      'Blockers: invisible walls that stop tokens but not sight or light, drawn from the Props tool round furniture, statues or a pit. Players never see them',
      'The fog tool is gone: walls and lighting do its job now, and fog from older maps is cleared',
      'Pick the kind of light (candle, torch, lantern, daylight) along the top before placing it, and a light’s rings only show when it’s picked. New icons for lights, props and map settings',
      'Drag a box to select things: props in the library, notes and folders in the notes list, and walls or blockers on the map',
      'Players only find a scene in their Sessions box once it’s been presented while they were at the table. The DM can show or hide any scene by hand',
      'Text shown to just one player can be labelled “Hidden - Only Shown to You”, worded your own way, or not marked at all, scene by scene',
      'Show to players always asks who to show it to, and the player list’s right-click menu can open a sheet, force a roll or remove a player from the table',
      'A redesigned force roll window, a regrouped top bar with Friends as an icon, the campaign’s name and Leave at the top left for players, and a Clear history button in the dice tray'
    ]
  },
  {
    version: '0.14.0',
    title: 'Maps of your world, and who thinks what of the party',
    highlights: [
      'A World Map box: as many maps as you like, each with its own picture (up to 64 MB). Pin places, notes, quests and people in any colour, walk the party along a trail, and reveal the map through fog of war. Players only ever get the parts you’ve revealed',
      'Give a map a scale in any unit, from feet to trillions of miles, or set it by measuring between two places you know. Trails, the new Measure tool and a scale bar all read in that unit, and you can zoom right down to the picture’s pixels',
      'Pins can orbit other pins as the calendar moves on: planets round a sun, moons round a planet, drawn as spheres of any size, with real diameters and distances, and locked to their orbit if you like',
      'A Reputation tracker for NPCs, factions, guilds, temples and kingdoms: standing from −10 to +10, its history, secret notes, who belongs to what, and only what you choose to show the party',
      'A Party stash with a shared purse: loot from the Codex or written in, taken out and put back by players, and quest rewards (Codex items too) land in it when a quest is finished',
      'Personal quest notes for each player, a Move time button on the calendar (an hour to years, or a journey at a travel pace), and Ctrl+K finds quests, hints, people, maps and pins',
      'Deleting something offers Undo for a few seconds (Ctrl+Z too), the map has its own undo and redo, and ? shows every keyboard shortcut',
      'A session’s scenes can be put in order by hand, and the order they read in no longer slips when boxes differ in size',
      'On the combat map, imported maps keep their exact shape so they line up with the grid, and doors simply open instead of swinging out'
    ]
  },
  {
    version: '0.13.0',
    title: 'A browser on the table, and quests with more to them',
    highlights: [
      'A Browser box: tabs, an address bar that also searches, kept pages on a start page, Ctrl+scroll to zoom a page, and as many Browser boxes as you like (Add ▸ Browser window). Each account has its own logins, ads and trackers are blocked, and only the tabs you’ve looked at most recently stay loaded',
      'Tables in notes are edited in place: click a cell to type, Tab and Enter to move, + strips and a right-click menu to add, move, align or delete rows and columns. Narrow notes scroll a table instead of squashing it',
      'Roll tables: a table with a d6 (or d20…) first column, or ranges like 1-2, gets a die that rolls it and lights up the row',
      'A right-click menu in notes: cut, copy and paste, formatting, and insert an image, a link, a statblock, a table, a roll table, a dice roll, an NPC name or a divider. Pasting cells from a spreadsheet makes a table',
      'Quests: a new quest unrolls on players’ screens when you show it, notes and hints you reveal one at a time, rewards in any coins (your packs’ too), quests for chosen players only, and finished quests fold away',
      'Show a handout to chosen players instead of the whole table',
      'Scenes have an Autoplay switch for their music and an Auto-load switch for their fight, and cues run for the first scene when you start presenting',
      'The goblin reads while anything loads, from the startup screen to a web page',
      'The canvas’s dot grid no longer jitters while a trackpad zooms, and the mood download buttons are quieter'
    ]
  },
  {
    version: '0.12.0',
    title: 'Quests, handouts, and a lighter download',
    highlights: [
      'A Quests box: quests with who gave them, details and rewards (gold, XP, items), secret until you show the party, and completed ones split their gold and XP between the players at the table',
      'Handouts: show any note or picture on every player’s screen while hosting, with DM-only parts removed',
      'Ctrl+K (or the magnifier in the corner) finds any note, tool or creature',
      'Notes list the other notes that link to them',
      'The built-in music, ambience and Sound Board sounds stream instead of shipping with the app, with download buttons to keep them offline, so the installer is about a quarter of the size',
      'Your own songs, sounds, moods and names sync to every computer you sign in on',
      'The presenter shows a scene’s fights and music as chips, marking the song that’s playing; scene numbers and arrows follow a scene as you drag it; your own music can be cued on scenes',
      'Saved encounters are a tab in the Initiative box, and Quests takes their place on the bar',
      'Hosting is a button beside the campaign’s name; the campaign and character switchers are a small icon in the corner',
      'Saved layouts bring back every box where it was, reopening closed ones; built-in layouts only move the tools',
      'Trackpads: two fingers pan, a pinch zooms, and dragging empty canvas pans',
      'Right-click menus and dialogs work from the keyboard',
      'Players’ names come from their accounts, and sign-in locks for 15 minutes after 10 wrong passwords'
    ]
  },
  {
    version: '0.11.3',
    title: 'Notes on the calendar, and a round of fixes',
    highlights: [
      'Players can open the note paired with an event on the calendar’s current day, read-only',
      'Starting a presentation opens the Sessions box for players who don’t have it out',
      'Monster and spell sounds from the Codex only play for whoever clicked',
      'Deleted campaigns no longer come back',
      'The DM can write in the party chat again, and friend message notifications stay up',
      'Pinned boxes can’t get stuck above the top of the canvas'
    ]
  },
  {
    version: '0.11.2',
    title: 'Secrets in any note',
    highlights: [
      'Hidden (::) text works in every note: only its writer and the DM can read it',
      'Select lines, right-click and Hide them; right-click inside a hidden part to choose which players can also see it, or to Unhide it',
      'Hidden parts show as a labelled box saying who else sees them, and edits by people who can’t see them keep them',
      'Present brings up your presenting controls again, even with the Players box closed',
      'Players only see a session once you present it, and only the scenes you’ve shown',
      'Players see enemies in their real turn order unless you turn on Random enemy order for players',
      'Players can see every combatant’s wounds on their Combat screen'
    ]
  },
  {
    version: '0.11.1',
    title: 'Busier scenes, and an encounter library',
    highlights: [
      'Scenes can have several encounters and several songs. The first song plays when the scene comes up, and every encounter and song is a button on the presenter bar while you present',
      'New scene boxes open bigger, with room to write under the cues',
      'The Encounter Library is its own tool on the canvas and a tab in Combat: load an encounter’s enemies, save their positions, make it the map’s encounter, edit or delete it',
      'Dismemberment redesigned to match the tracker, with wound tags for you and the players',
      'Your own songs and sound effects now play for the other players, and choosing a profile picture works in the installed app',
      'Clicking and selecting text in notes lines up with the mouse at any canvas zoom',
      'The music box’s volume and crossfade sliders stay inside the box, and the battle map’s snap button is labelled'
    ]
  },
  {
    version: '0.11.0',
    title: 'A fresh coat of paint, and a face for everyone',
    highlights: [
      'Set a profile picture in Settings → Profile. Friends, messages and your party see it',
      'Your account is now a circle top left beside the mode switch, with a quick menu and a redesigned Settings window split into clear pages',
      'Colours reworked: pick an accent and a background tone from swatches that show the real result, in light and dark, with contrast kept readable. Dark mode borders, text fields and sliders stand out properly now',
      'Music and sound board redesigned. Drop in your own songs and sound effects and everyone at the table hears them; rename anything with a right-click, and make your own moods and sound categories',
      'Minimised boxes on the canvas each get their own small view, like a mini music player or the party’s faces',
      'Initiative tracker and encounter builder redesigned, with a searchable monster picker instead of a giant list',
      'Calendar and calendar builder redesigned, with an easier time of day and ready-made calendars to start from',
      'Codex, Friends, Content Packs and Messages redesigned to match the rest of the app',
      'Text on the canvas stays sharp at every zoom',
      'The battle map opens centred on its centre point, and new tokens line up level with it',
      'Fixes: making a session no longer drops you into its collection, and :: hidden text is hidden from players again'
    ]
  },
  {
    version: '0.10.0',
    title: 'A table you lay out yourself',
    highlights: [
      'The DM and player screens are now one big canvas: every tool, note, statblock and sheet is a box you can move, resize, minimize, pin and zoom around. Save the arrangement as a layout to come back to. Prefer the old sidebars? Settings → Appearance → Classic layout',
      'Right-click the canvas to add a note, monster statblock, sticky note, image, collection or session right where you clicked, or open a player’s sheet or a closed tool there',
      'Statblocks on the canvas are rollable (checks, saves, skills, attacks, damage), and the rolls stay private to the DM. A new monster editor shows which roll buttons each action gets and can write attacks for you; SRD and pack monsters are saved as your own copy',
      'Sessions are collections: each scene is a note box, numbered and joined by arrows in the order it reads. Present from the collection and step through with the pinned controls. Players only see scenes you’ve presented, and their Sessions box shows the live scene without opening anything',
      'Collections tuck boxes into a tile that opens like its own canvas, and stay open when you switch between DM and Player. Closing a session’s tile keeps it in the Sessions box',
      'A session timer and stopwatch in the dock, an encounter builder with monster cards, a difficulty meter and a tagged library, and enemy positions saved into encounters so scenes load them back onto the same squares',
      'Homebrew Codex entries and images can go on the canvas, spells show their details on hover in Add Spell, and hover cards never cover what they explain',
      'A What’s New post like this one opens once after each update; reopen it from the changelog'
    ]
  },
  {
    version: '0.9.1',
    title: 'A new character creator, and packs per character',
    highlights: [
      'A brand-new character creator that fills the page and follows the 2024 order: class, background, species, ability scores, spells, then name and details. Your character fills in on a card beside you as you choose',
      'Pick skills and spells from cards that say what they do (hover a spell to read it in full), and set ability scores by picking a score and clicking an ability, or dragging it there. Standard array, point buy, rolling and typed-in scores all work, with a “Suggest” button for your class',
      'Spellcasters choose their cantrips and 1st-level spells as part of making the character, and the Details page has room for a portrait, alignment, personality and backstory',
      'Each character now has its own content packs, picked when you make them, so packs no longer mix between characters. Existing characters keep the packs they already use, and a campaign’s packs are the starting point for a character made in it',
      'An Edit button beside each character in the bottom-left menu opens the creator again, filled in. Changes keep your levels, later choices, inventory, hit points and higher-level spells',
      'Big packs no longer slow the app down: switching tabs, saving a character and the level-up menu are much quicker',
      'A pack that renames something from another pack (a renamed subclass, say) no longer has both versions selected at once in the level-up menu, and a pack’s own Paladin or Wizard replaces the built-in one',
      'Subclass toggles always appear on the sheet, including ones that share a resource like Channel Divinity, and Paladins get Channel Divinity from 3rd level',
      'Spell searches (the creator, the sheet’s Add Spell and the Codex) can show only homebrew or only SRD spells, and homebrew spells now appear in the Codex’s spell list'
    ]
  },
  {
    version: '0.9.0',
    title: 'Ship combat, simpler crews, and a viewer that looks like the app',
    highlights: [
      'Fire a ship’s weapons from the battle map: pick a gun and a target, and it checks the gun’s arc and reach, rolls to hit against the target’s armour class, then rolls damage with ship scale. Damage past a side’s threshold, critical hits from the critical-hit table, and weapon cooldowns are all tracked',
      'Crewing is simpler: each ship has one hired-crew tier (Green +3, Trained +5, Veteran +7, Elite +9) that works every station and gun nobody from the party is at. Put party members (or test players) at a station from the ship’s Stations tab, and they roll with their own Dexterity and proficiency',
      'A ship panel with Ship, Stations and Weapons tabs, for the DM and (to look at and roll from) for players. Station actions are buttons to roll, with a card on hover explaining how each one works',
      'Hull and component damage in one list. Components have a quarter of the ship’s hit points, and their health shows as small bars you can edit. Ships already in a campaign are corrected when they load',
      'Everything for a fight is in the Combat screen: the initiative tracker, encounter building and vehicles sit in its left panel. Click anyone’s initiative to roll a d20 (right-click to type a number), and the Combat button is always there',
      'Tokens can face a direction and have their own width and height. Vehicles are sized to match (a Colossal ship is 6 squares), and long ships turn on their side when they face east or west',
      'Select a token to get a popup beside it to hide, lock, turn, resize or light it',
      'Quick stand-in test players, so you can try out crews and maps on your own',
      'The web viewer now looks like NoteGoblin: character sheets use the app’s layout and tabs, with checks, attacks, damage and spells you can tap to roll, and campaigns show the app’s folder tree beside the open note',
      'Homebrew backgrounds show their origin feat’s name and description in character creation, along with their skills and tool, instead of “No description available”'
    ]
  },
  {
    version: '0.8.0',
    title: 'Read your notes and character sheets on your phone',
    highlights: [
      'New read-only web viewer at relay.notegoblin.uk/viewer — log in with your NoteGoblin name and password from any phone or browser, and add it to your home screen like an app',
      'Your character sheets now sync to your account and show up there in full: hit points, armour class, abilities and saves, skills, attacks, spells and slots, resources, features, equipment and backstory — with every number worked out exactly as the app does, homebrew content included',
      'Campaigns you run are there too: pinned notes, folders, search, links between notes, and dice buttons you can roll right on your phone. DM-only and private notes are labelled',
      'The viewer wears your account’s colours from the desktop app',
      'Clerics, Druids, Wizards and Paladins now prepare the number of spells their 5.2.1 class table gives for their level, instead of the old ability-modifier formula'
    ]
  },
  {
    version: '0.7.2',
    title: 'Fix: adding a vehicle to initiative',
    highlights: [
      'Adding a vehicle to the initiative tracker (Add to initiative, in the Vehicles tab) no longer breaks the app',
      'Loading an encounter from a session scene can no longer add its monsters over and over'
    ]
  },
  {
    version: '0.7.1',
    title: 'Walls, light and sight on the battle map',
    highlights: [
      'Walls, doors and windows: draw whole rooms by dragging, or walls corner by corner. Corners snap to other walls and to the grid, rooms sit flush and share walls, and doors and windows drop straight into a wall. Click a door or window with Move to open or close it',
      'Walls and closed doors stop tokens — they stop at the wall and slide along it, even mid-drag (the DM can hold Alt to drag through). Windows are glass: you can see through them, and climb through once they’re open',
      'Line of sight and lighting: once a map has walls or is dark, players only see what their party can see. Set the map to bright, dim or dark, place lights, and give tokens a torch or lantern; darkvision comes from character sheets. Rooms they’ve explored stay on their map, dimmed',
      'Live play: everyone sees tokens being dragged, light and sight follow them as they move, enemies come into view the moment they’re in sight, and tokens glide to new spots instead of jumping',
      'The map goes on for ever: add as many map images as you like, then move and size them to line up with the grid. A marker shows the map’s centre, with a button to get back to it',
      'A tidier toolbar: tools down the left (with keys — V, R, S, F, W, L, I), each tool’s options along the top, and undo, redo, snapping and map settings in the corner',
      'The Combat tab’s side panel: initiative to type or roll, hit points (temporary hit points first), and a character’s actions and spells from their sheet; monsters’ traits and actions with dice to click. Players get the same for their own character, and can look at the rest of the party’s',
      'Players’ hit points follow their character sheets both ways — the DM’s damage lands on the sheet, and healing on the sheet shows in the fight',
      'Test players: add stand-ins (playing one of your own characters) to try a map out, and use “Play as” to see and move as any player or the whole party'
    ]
  },
  {
    version: '0.7.0',
    title: 'Combat on a battle map, and vehicles of every kind',
    highlights: [
      'A new Combat tab (the crossed swords, top left): a battle map with a token for everyone in the initiative order, sized to match. Move tokens, measure with the ruler, and drop spell areas (cone, sphere, line, cube) sized by dragging, from a square’s corner or centre, with snapping you can turn off',
      'Click anyone on the map to see their hit points, deal damage or heal, add conditions and roll their attacks — monsters straight from their statblocks, players from their character sheets',
      'Fog of war: paint it with a brush, lines, point-by-point shapes, squares or circles, cut holes out of it the same ways, and move or delete any piece of it',
      'Upload a map image and set its grid; Ctrl+Z and Ctrl+Y undo and redo anything on the map; tokens, spell areas and fog can be locked in place; the side panels resize and fold away',
      'Players see the map live when they join: fog is solid for them, anything under it stays secret, and they can move their own token and roll their own attacks',
      'Battles: give each encounter its own map. Enemies go back where you left them every time you load it, and party start spots you set while prepping are where players appear — loading the encounter from a session scene brings its map up too',
      'Hide creatures and spell areas from players and reveal them mid-fight; a hidden creature is missing from their turn order as well',
      'Vehicles: make mounts, carts, ships or starships in the Workshop — hit points, components, crew stations, weapons, fuel and other resources — then track them in a campaign’s new Vehicles tab. Crew fire their station’s weapons, and vehicles can join initiative',
      'Unsaved changes in the Homebrew Workshop are kept when you switch away, until NoteGoblin closes'
    ]
  },
  {
    version: '0.6.11',
    title: 'Homebrew fixes: crits, repeated features and +2/+1',
    highlights: [
      'A lowered critical range now counts when you roll: with Improved Critical or a homebrew feature that crits on 19–20, a 19 on a weapon attack is a critical hit. The Attacks heading shows your range',
      'Workshop: lowering the critical range needs “At most” (At most 19 crits on 19–20) — it now warns if you pick “At least”, which can’t lower it',
      'A homebrew class that repeats a feature at several levels (an Ability Score Increase or Feat at 4, 8, 12…) now gets a separate pick at each level, offered when you level up, instead of the first pick counting twice',
      'Background ability increases stop at +2 on one ability, as the rules say, and a background that offers three abilities shows them as simple − / + boxes',
      'Reminders now sit above Resources on the character sheet'
    ]
  },
  {
    version: '0.6.10',
    title: 'Dice you can click, and a calendar you can jump around',
    highlights: [
      'Calendar: click the month and year above the grid to go straight to any era, year, month and day — Show just looks at it, Make it today moves the campaign there',
      'A new calendar starts in its most recent era instead of year 1',
      'Statblocks roll: write `dice: 1d10` in a monster’s actions or traits (or its hit points) and it becomes a button that rolls in the dice roller — in notes, the Bestiary, the encounter panel and the Workshop',
      'Monsters made with the Workshop’s monster form get rollable hit points and damage automatically',
      'Using an action or an item’s ability now rolls its dice: its attack, then its damage, healing or temporary hit points (set from the actual roll). Actions with damage or healing but no uses get a Use button too'
    ]
  },
  {
    version: '0.6.9',
    title: 'A new character sheet',
    highlights: [
      'The character sheet has a new layout: who you are, hit points, AC, initiative, speed and resources down the left; your six abilities with their saves across the top; skills, passive scores and resistances on the right; and everything else in tabs — Actions, Spells, Features, Inventory, Class and Story',
      'Level up straight from your character card — pick the class if you have more than one, and the button lights up once you have the XP for it. Class levels use − and + buttons instead of a tiny number field',
      'The Class tab is a proper table for every class, homebrew included: features by level (hover one to read it), the class’s own columns and spell slots, with your current level highlighted. Big homebrew tables scroll sideways with the level column kept in view',
      'Spells shows your save DC and spell attack (click to roll) next to your slots, and spell cards are smaller, grouped by level',
      'Features tells you how many choices you still have to make and jumps to the first one',
      'Resources are pips you click to spend, right on the sheet; inventory shows how much you’re carrying as a bar beside your coins',
      'Hover a skill to see where its bonus comes from and its passive score, or an ability to see which improvements and feats raised it. Hover cards only catch the mouse wheel when their text is too long to fit'
    ]
  },
  {
    version: '0.6.8',
    title: 'Homebrew catches up',
    highlights: [
      'Homebrew damage cantrips now show on the Combat tab with their attack or save and dice, scaling at levels 5, 11 and 17 like the SRD’s',
      'Workshop: the weapon mastery effect can be added and edited in the effect editor, and a weapon choice can be limited to melee or ranged weapons, or to ones the character is proficient with'
    ]
  },
  {
    version: '0.6.7',
    title: 'Spells you can roll, Expertise and Weapon Mastery',
    highlights: [
      'Spells on the Spells tab now show their save DC (with the ability) or attack bonus, and their damage or healing — click the dice to roll them',
      'Upcasting: a spell with higher-level slots available gets a level picker next to Cast, which spends that slot and shows the bigger dice (Fireball at 5th level is 10d6)',
      'Cantrips grow at levels 5, 11 and 17 on the Combat tab (Fire Bolt is 2d10 at level 5), and healing spells add your spellcasting modifier',
      'Expertise is a real pick for Rogues (levels 1 and 6), Bards (2 and 9) and Rangers (Deft Explorer, which also asks for two languages, and level 9) — only skills you’re proficient in can be chosen. Skills you’d already marked as Expertise fill those picks for you',
      'Homebrew: new “Expertise in skills of their choice” effect in the Workshop, and a skill choice can be limited to skills the character is already proficient in',
      'Weapon Mastery: Barbarians, Fighters, Paladins, Rangers and Rogues pick the kinds of weapons they’ve mastered (Fighters 3, rising to 6; Barbarians melee weapons, 2 rising to 4), and those weapons’ attacks show their mastery — Sap, Topple, Vex and the rest — with what it does on hover',
      'Every SRD weapon now has its mastery property, and homebrew weapons can have one too (in the guided weapon form, or the full editor); a homebrew class can grant Weapon Mastery with a new Workshop effect'
    ]
  },
  {
    version: '0.6.6',
    title: 'More of the SRD on your sheet',
    highlights: [
      'Class features now change your numbers: Extra Attack, Barbarian Danger Sense, Fast Movement and Feral Instinct, Bard Jack of All Trades, Monk Martial Arts (your Martial Arts die and Dexterity for unarmed strikes and Monk weapons), Disciplined Survivor and Body and Mind, Paladin Aura of Protection and Aura of Courage, Ranger Roving and Feral Senses, and Rogue Slippery Mind',
      'Clerics choose a Divine Order (Protector or Thaumaturge) and Druids a Primal Order (Magician or Warden) on the Features tab',
      'Subclasses: Champion crits on 19 (then 18) with Remarkable Athlete, Draconic Resilience’s HP and AC, Lore’s three bonus skills, Mindless Rage, Aura of Devotion, Second-Story Work, and the Life, Devotion, Draconic and Fiend spell lists, always prepared at the right levels',
      'Species: Dwarven Toughness and Resilience, Gnomish Cunning, Goliath Powerful Build, a Tiefling’s Thaumaturgy and legacy resistance, Dragonborn ancestry (resistance and a Breath Weapon that scales), uses for Breath Weapon, Stonecunning, Adrenaline Rush, Relentless Endurance, Large Form and Draconic Flight, and reminders for Brave, Luck and Resourceful',
      'The Skilled feat asks for its three skills',
      'Keen Senses now asks you to pick Insight, Perception or Survival — in the character creator and on the sheet — and gives you proficiency in it',
      'Fey Ancestry shows as a reminder on your sheet: Advantage on saving throws to avoid or end the Charmed condition',
      'High Elves can swap Prestidigitation for any other Wizard cantrip from its card on the Features tab (as you can after a Long Rest); it starts as Prestidigitation',
      'A Drow’s darkvision is 120 ft. and a Wood Elf’s speed is 35 ft. on the sheet, and every species with Darkvision now shows its range (120 ft. for Dwarves and Orcs)',
      'The character creator shows a species’ other choices (like Keen Senses) right on the species step',
      'SRD magic items now work on your sheet once equipped (and attuned, if they need it) — every magic item now has an Equip button in your inventory',
      'Magic items change your numbers: Ring and Cloak of Protection, +1/+2/+3 armour, Dragon Scale Mail, Bracers of Defense, Belts of Giant Strength, Gauntlets of Ogre Power, Amulet of Health, Headband of Intellect, Ioun Stones, the Luckstone, Robe of the Archmagi, Wand of the War Mage, resistance rings and more — plus swimming, climbing and flying speeds, darkvision, and toggles for Boots of Speed, Wings of Flying and Flame Tongue',
      'Magic weapons add their bonus to the matching weapon you have equipped; a “Weapon, +1” or “any sword” asks which weapon it is right on its inventory card (so does a Ring or Armor of Resistance’s damage type)',
      'Wands, staffs, rings and other charged items track their charges, and a long rest gives back what the item regains at dawn (a wand’s 1d6 + 1) instead of refilling them all',
      'Conditions: add Blinded, Charmed, Frightened, Grappled, Invisible, Paralyzed, Petrified, Poisoned, Prone, Restrained, Stunned, Unconscious and the rest from the Conditions card on the Overview tab — they set Advantage or Disadvantage on your attacks, checks, saves and initiative, drop your Speed to 0, and remind you of the rest (like auto-failing Strength and Dexterity saves)'
    ]
  },
  {
    version: '0.6.5',
    title: 'Magic Initiate by spell list, and homebrew choice fixes',
    highlights: [
      'Magic Initiate is now three feats — Magic Initiate (Cleric), (Druid) and (Wizard) — like the 2024 rules and D&D Beyond, each offering only its own list’s cantrips and spell',
      'Acolyte grants Magic Initiate (Cleric) and Sage grants Magic Initiate (Wizard)',
      'You can take Magic Initiate more than once with a different list each time — say Cleric from your background and Wizard from Human Versatile',
      'Existing characters keep every spell they picked: their Magic Initiate becomes the version that matches their background, or the list most of their spells came from',
      'Homebrew: a choice with no abilities (or skills, spells, feats) ticked now offers all of them, as the Workshop says, instead of nothing — so a custom background’s ability score increase can be picked',
      'Homebrew: the character creator’s background step now offers a custom background’s own ability scores',
      'Homebrew: new “Proficiency with a weapon of their choice” effect in the Workshop — the player picks a weapon (any, or just simple or martial) and attacks with it get their proficiency bonus'
    ]
  },
  {
    version: '0.6.4',
    title: 'Attunement',
    highlights: [
      'Items that need attunement now have an Attune button in your inventory, next to Equip — a homebrew item that needs attunement works (its bonuses, charges and reminders) once it’s both equipped and attuned',
      'Your inventory shows how many items you’re attuned to, out of the usual 3, and warns if you go over'
    ]
  },
  {
    version: '0.6.3',
    title: 'See what the updater is doing, and a new look for updates',
    highlights: [
      'The “update ready” pop-up is now a NoteGoblin card in the corner instead of a plain Windows box — Restart now, or Later',
      'The installer has a fresh look with the NoteGoblin logo and colours',
      'When an update is found, a small pill next to the version number shows it downloading and how far along it is — updates download in the background, so before this it looked like nothing was happening',
      'Once it’s downloaded, the pill becomes “Restart to update”, so you can install it whenever suits you, even after choosing Later',
      'Click the version number for a Check for updates button and the updater’s status, and if a check fails it now says why (like “No internet connection”) instead of failing silently'
    ]
  },
  {
    version: '0.6.2',
    title: 'A smaller download and homebrew item fixes',
    highlights: [
      'The app is about half the size to download: the soundtrack is stored more efficiently (you won’t hear a difference), and unused language files are no longer included. This update downloads the music once more; later updates are small again',
      'The Homebrew Workshop and the Codex load the first time you open them, so the app starts a little faster',
      'An item’s charges only show on your sheet while the item is in use — equipped, attuned if it needs attunement, or always for items that work just by being carried — and each charged item keeps its own count, named after the item',
      'Homebrew weapons and item charges now show the item’s description when you hover over them'
    ]
  },
  {
    version: '0.6.1',
    title: 'Make something: homebrew without the jargon',
    highlights: [
      'The Homebrew Workshop now opens on "What do you want to make?" — pick a magic item, weapon, armour or shield, spell, feat, species or monster and fill in a form worded like a D&D book: rarity, "+1 to attack and damage", resistances, darkvision, charges, damage dice and more, with the character sheet maths worked out for you',
      'A live preview shows it as it will appear in the Codex, and "Try it on a character" shows exactly what it changes on a sheet of any class and level — "Armor Class 12 → 13", a new attack, a spell\'s damage at each slot level',
      'Monsters: set the challenge, ability scores and hit dice, and attacks, saving throws, hit points, initiative and passive Perception are written into the statblock for you. Statblocks now have bonus actions, lair actions and an initiative line too — the initiative tracker rolls with it',
      'New things go in your My Homebrew pack, or pick another pack with "Save to". Things you\'ve made are listed by pack and type, and each can be reopened, deleted, or opened in the full editor for anything the form doesn\'t cover',
      'The full editor uses plainer words (Contents, New rules terms, Rename things, Pick lists), and its Contents list folds by section so big packs stay manageable'
    ]
  },
  {
    version: '0.6.0',
    title: 'Homebrew: content packs and the Homebrew Workshop',
    highlights: [
      'New Homebrew Workshop — the hammer button next to DM and Player mode — for making your own content packs: classes, subclasses, species, backgrounds, feats, spells, items, creatures and more, with forms for everything, a level-table grid for classes, and a starter shortcut for whatever you want to make first',
      'Effects are added by saying what they should do ("a bonus to a number", "a pool of points", "+1 to an ability of their choice"…), formulas show what they work out to and read back in plain English, problems are explained in plain words with a Fix button where there\'s an obvious fix, and a test character beside the editor highlights what each change does',
      'Simple mode keeps the Workshop uncluttered; tick Advanced for every option and the JSON views. A short tour walks you through it the first time',
      'Content packs: import and export .ngpack.json files, and the DM enables packs per campaign from the new Content Packs button — players get them automatically, even offline. The DM pushes updates and chooses which pack wins when two rename the same thing',
      'Homebrew works across the character sheet: pack classes, species and backgrounds in the creator and level-ups, pack skills, stats and counters on the Overview, actions where you choose how many points to spend, temporary points, short-rest recovery, toggles, companions and summons with their own HP and attacks, damage reduction, pack conditions and currencies, and renamed terms (like "Spell Slots" or an ability) throughout',
      'The Codex has a Homebrew section for everything in your packs, pack spells and items can be added from the Spells and Inventory tabs, and creatures can live in packs — "Save to Bestiary" now saves into your own My Creatures pack, and creatures saved on this device can be moved into it',
      'Choices are simpler: each card shows what you picked and a Choose / Change button, and the full list opens in its own window with search and each option\'s description. Ability score increases are a single row of six +/− buttons',
      'New Damage and Heal buttons on the hit point box — damage comes off temporary HP first — and levelling down now lowers your HP too',
      'A Randomize button for ability scores in the character creator, and icons throughout the app instead of emoji',
      'Fixed a feat that can only be taken once (like Magic Initiate) being picked twice — once from a background and again from Human Versatile'
    ]
  },
  {
    version: '0.5.16',
    title: 'Simpler choices and level-ups',
    highlights: [
      'Every choice on the character sheet — Ability Score Improvements and feats, Fighting Styles, Metamagic, Eldritch Invocations, subclass options, spell picks, species traits — now uses one consistent card on the Features tab and in the level-up popup, ready for homebrew content in upcoming updates',
      'No more Choose/Apply buttons: picking from a list is the choice, and you can change a single pick right from its dropdown',
      'Ability Score Improvements are now two quick steps: pick "Ability Score Improvement" (or a feat) for the slot, then pick your two +1s — the same ability twice gives +2',
      'Circle Spells and lineage spells (like a Tiefling\'s Fire Bolt) are added automatically instead of behind a grant button, and show up on the Spells tab, in Actions and under Reactions',
      'Each feat now shows on the choice that picked it, instead of in a separate Feats section',
      'Fixed the level-up popup briefly showing "nothing new" before your new features appeared',
      'The Skills column is narrower, giving the Combat area more room'
    ]
  },
  {
    version: '0.5.15',
    title: 'A new rules engine under the character sheet',
    highlights: [
      'Every number on the character sheet — abilities, saves, skills, AC, initiative, speed, HP, attacks, spell DC and slots, class resources — now comes from a new rules engine that will power homebrew content (custom classes, feats, spells and items) in upcoming updates',
      'Archery now adds +2 to ranged weapon attacks automatically, and Alert adds your proficiency bonus to Initiative (including in the Initiative Tracker) — both used to be notes you had to apply by hand',
      'Weapon proficiency now follows your class: a weapon you aren\'t proficient with shows a "Not proficient" tag and no longer adds your proficiency bonus to the attack roll',
      'Resistances, immunities and vulnerabilities granted by a feature, item or active buff now show on the sheet automatically, not just Rage\'s',
      'Rolls the DM forces now apply exhaustion\'s disadvantage, matching the sheet'
    ]
  },
  {
    version: '0.5.14',
    title: '0.5.13 bug fix',
    highlights: [
      'Fixed a shared relay account still failing to reconnect its real campaign data ("an existing row already uses this id under a different name") in the specific case where this device already held two local copies of the account under different names — the two are now merged into one instead of the login being blocked'
    ]
  },
  {
    version: '0.5.13',
    title: 'Cross-device login and appearance-sync fixes',
    highlights: [
      'Fixed logging into a shared relay account sometimes failing to reconnect its real campaign data ("an existing row already uses this id under a different name") when the locally-typed display name didn\'t exactly match how it was stored — it\'s now correctly recognized as the same account and reconnected instead of blocked',
      'Fixed a device that had already customized its own appearance silently overwriting a different account\'s saved theme/colors with its own the moment that account logged in for the first time with nothing saved yet — appearance sync is now tracked per local identity instead of one shared bucket per device'
    ]
  },
  {
    version: '0.5.12',
    title: 'Dismemberment, a redesigned combatant card, and app-wide fade animations',
    highlights: [
      'New optional Dismemberment system for the Initiative Tracker (per-encounter toggle in the gear menu) — a hit dealing 1/4 max HP offers small losable parts (hands, fingers, eyes, ears), 1/2 max HP offers whole limbs, and a killing blow dealing full max HP in one hit offers beheading or bisection; rolling now chases a highlight across the options before landing on one instead of just appearing instantly',
      'Connected players now join the Initiative Tracker automatically the moment they connect — the "+ Add Players" button is gone',
      'Redesigned the Initiative Tracker\'s combatant card — initiative and AC sit as icon+value columns beside the name, HP got its own bigger heart-shaped column, and the "PC"/"Monster" tag is gone (redundant with the card\'s own layout)',
      'Cards, menus, popovers, and tags now fade in when they appear and fade out when dismissed, instead of just snapping in and out of existence, across the whole app',
      'Fixed hover tooltips (spell/item/monster cards) sometimes rendering below the cursor for a frame before snapping to their correct position above it',
      'Fixed a shared relay account occasionally failing to log in on a device that had previously been used to test a different account, with a raw database error instead of a real explanation — that leftover state is now cleared automatically'
    ]
  },
  {
    version: '0.5.11',
    title: '0.5.10 bug fix',
    highlights: [
      'Fixed a shared relay account getting permanently stuck as "not connected" once its local password fell out of sync (e.g. after a password change from another device) — logging back in with the account\'s current password now reconnects it instead of failing forever'
    ]
  },
  {
    version: '0.5.10',
    title: 'Full dice icon set and a redesigned initiative tracker',
    highlights: [
      'Every die shape (d4, d6, d8, d10, d12, d20) now has its own icon, and the roll popup automatically shows the correct one for whatever\'s actually being rolled — a check still shows a d20, but a 2d6 damage roll shows a d6, a d6+1d8 shows a d8, and so on — instead of always showing a d20 regardless of the roll',
      'Fixed the roll popup briefly flashing a d20 before switching to the correct die shape on a damage roll — it now shows the right die from the very first frame',
      'Fixed the roll popup\'s d20 losing the wireframe lines around its front face',
      'Initiative Tracker: status effects now add through a single "+ Status" button that opens the full list, instead of a row of always-visible quick-toggle chips',
      'Initiative Tracker: initiative, HP, and AC are now shown inside dice/heart/shield icons on each combatant\'s card instead of plain labeled fields, and HP damage/heal now opens a small amount field next to the − and + buttons instead of a separate typed-amount box'
    ]
  },
  {
    version: '0.5.9',
    title: 'Every spell and monster makes noise, plus a smarter encounter builder',
    highlights: [
      'Every spell now has a Cast button — cantrips included — that plays a one-shot cue picked automatically by what the spell actually does; all 321 SRD spells are covered',
      'Clicking a monster or spell in the Codex now plays its sound too, and a monster\'s own cue plays automatically (broadcast to the table) the moment its turn comes up in the Initiative Tracker; the Creatures cue set was expanded from 9 to 21 so aberrations, fiends, celestials, constructs, and more each get their own voice instead of one generic growl',
      'New "+ Add custom SFX" option on a Spell or Monster\'s Codex page — pick your own audio file to override its auto-picked cue (local to your own device)',
      'Combat & Turn Flow cues (Initiative Start, Turn Change, Death Saves, End Combat) are no longer a manual Sound Board menu — they now play automatically off the Initiative Tracker\'s own actions',
      'New "Playing the Game" tab in the Codex — the full SRD ability check/combat/movement/resting rules, plus a Conditions & Status Effects reference (Stunned, Blinded, Prone, Cover, and the rest), browsable by DM and players at any time',
      'Goblin Bard\'s Ambient layers now react to the active campaign\'s own calendar — rain and wind levels rise and fall automatically (scaling with intensity, not just on/off) to match today\'s weather, only while a mood is already selected and playing',
      'The Initiative Tracker\'s Build Encounter panel now has one-click Easy/Medium/Hard/Deadly buttons that generate a mixed-species encounter sized to the actual party (or a manually entered hypothetical one), plus a monster search dropdown with mouse-following statblock previews',
      'Sound Board cues now get a small random pitch variation on every play, and are capped at 10 seconds with a fade-out instead of running long uncut',
      'Fixed a dis/adv roll\'s result sound sometimes playing a second time when dismissing the popup, and ambient wind/rain levels not updating when the campaign\'s current day changed'
    ]
  },
  {
    version: '0.5.8',
    title: 'Sound Board curation, ability cues, and roll color fixes',
    highlights: [
      'Curated five Sound Board categories with real audio — Weapon Impacts, Elemental & Damage, Spellcasting, Class Features, and Creatures & Combat — each cue randomly picking from several takes so a repeated sound never plays identically twice, plus a small random pitch variation on every play',
      'Activating a class feature on the character sheet (Rage, Divine Smite, Channel Divinity, Flurry of Blows, Metamagic, Arcane Recovery, and more) now plays and broadcasts that ability\'s Sound Board cue to the whole table — including from a joined player\'s own client, not just the DM\'s',
      'A natural 20 on an attack roll now plays a Critical Hit cue, and a natural 1 plays a random Miss/Whiff cue, both broadcast table-wide',
      'Fixed the roll popup\'s color (and its result sound\'s pitch) being based on the raw die face instead of the final total — a bad roll saved by a big modifier now reads as the decent-or-better result it actually was, and a damage roll now grades against its own die\'s range (a d6 grades 1-6, not against a d20\'s 1-20) instead of looking artificially bad next to a scale it was never rolled on'
    ]
  },
  {
    version: '0.5.7',
    title: 'Sound Board, synced ambiance, and note-embedded audio',
    highlights: [
      'New Sound Board toolbar button — a searchable, categorized menu of one-shot combat/magic/creature cues (weapon impacts, elemental damage, spellcasting, spell schools, class features, creatures, footsteps, turn flow), each triggering to every connected player when broadcasting is on',
      'A cue with multiple curated takes (e.g. several different sword-clang recordings) now picks one at random each time it plays, so a repeated cue never sounds identical twice in a row',
      'Goblin Bard\'s Ambient layers (wind, rain, crowd, etc.) now actually reach connected players instead of only ever playing on the DM\'s own device — they sync the same way music does',
      'Notes now support typing `OneShot: ` or `Statblock: ` inline for an autocomplete popup — picking a Sound Board cue inserts a clickable play button right in the note, picking a monster inserts its full stat block, both without leaving the keyboard',
      'Bundled audio (music, ambiance, dice/UI sounds) moved out of the app\'s compressed archive so future updates only re-download what actually changed instead of the whole audio library every time'
    ]
  },
  {
    version: '0.5.6',
    title: 'Interactive advantage/disadvantage rolls and dice reveal overhaul',
    highlights: [
      'Rolling with advantage/disadvantage now shows two dice you click independently, in either order, instead of both being rolled for you at once — the dropped die visibly flies away once both have landed',
      'A roll now reveals its raw die result first, then a "+5"/"−2" modifier chip flies in and the number updates to the real total, instead of the modifier being silently baked into the very first number shown; a natural 20 or 1 skips this and stays on the dramatic raw roll',
      'The die now colors itself by how good the raw roll was — red near a 1, grey around 10, green climbing to a natural 20, with a distinct purple for a "dirty 20" (hit 20 only via the modifier, not an actual natural 20)',
      'Dice-roll and crit/fumble sounds now play exactly when the result actually appears on screen instead of the instant a roll resolves internally, sometimes well before the animation caught up; added new whoosh (modifier impact) and result (ordinary reveal, pitched to the roll\'s quality) sound effects',
      'Fixed several stuck-forever bugs in the roll popup, a note-onto-note drag ejecting it to the wrong folder, spells not showing in the character sheet\'s spell picker despite being grantable via Magic Initiate, and a background-granted feat being unrecoverable once removed',
      'A spell\'s Action/Bonus Action/Reaction badge is now derived automatically from its casting time instead of a manual dropdown, and known spells are grouped by level in the Spells tab'
    ]
  },
  {
    version: '0.5.5',
    title: 'Character creation overhaul — SRD 5.2.1 species, classes, and backgrounds',
    highlights: [
      'Species, classes, and backgrounds now match the 2024 SRD 5.2.1 rules instead of 2014 — new species list (Goliath and Orc replace Half-Elf/Half-Orc), every class picks its subclass at level 3, and backgrounds grant an ability score increase plus a real Origin feat instead of a flavor-text feature',
      'Elf, Gnome, and Tiefling species grant a lineage/legacy choice with real cantrips and (for Elf/Tiefling) spells that unlock at character level 3 and 5',
      'Origin feats (Magic Initiate, Alert, Savage Attacker, etc.) and a background\'s ability score increase are now real, visible entries on the character sheet — previously they silently did nothing or showed as a stray note instead of an actual bonus/feat',
      'The character sheet\'s Race field is now a dropdown that actually drives Speed and Racial Traits, and prompts you to finish Human\'s or a lineage species\' choices if you switch to one',
      'Character creation wizard reorganized: name, alignment, and appearance now live together on the first step (each with a random-fill button), the final step is a full character summary instead of a couple of lines, and every extra choice (lineage, Origin feat, ability increase) has its own clearly separated section',
      'Warlock\'s Eldritch Invocations, Sorcerer\'s Metamagic, and per-level class features rewritten to match the 2024 rules (Pact Boon folded into Invocations, Paladin\'s Smite, etc.)'
    ]
  },
  {
    version: '0.5.4',
    title: 'Goblin Bard sync fixes',
    highlights: [
      'Fixed switching moods/tracks again before the previous crossfade finished sometimes leaving an old track stuck playing forever, immune to pause and the volume slider',
      'Fixed stale music from a previous session (or your own earlier solo tinkering) sometimes still playing after joining or leaving a session',
      'The volume slider now syncs to connected players, not just your own device',
      'Turning off "Broadcast to players" now stops players immediately instead of only affecting future picks',
      "Fixed custom tracks never actually reaching players — the relay's connection caps a single message's size, which was silently dropping a custom track's audio; it's now sent in smaller pieces and reassembled on their end"
    ]
  },
  {
    version: '0.5.3',
    title: 'Goblin Bard — synced music and sound effects',
    highlights: [
      'New Goblin Bard music system: pick a mood from a bundled library of tracks, played on loop with a configurable crossfade, optionally broadcast (with pause/resume/skip) to every connected player',
      'Right-click a mood to play one of its tracks specifically, or add/remove your own custom local tracks per mood — custom tracks broadcast to players too',
      'Session scenes can link a mood (and optionally a specific track) right in the scene note itself, alongside the existing Encounter link — auto-plays when that scene goes live',
      'Added curated sound effects for hosting, joining, disconnecting, dice rolls, resting, and messages'
    ]
  },
  {
    version: '0.5.2',
    title: 'Live session presentations, pinned notes, custom NPCs, and reliability fixes',
    highlights: [
      'New Sessions tab: build a scene-by-scene session deck (each scene is a real note with the full editor), present it live so connected players see the same scene the DM is on, and let players browse past sessions afterward',
      'Scenes support a `::` block syntax for DM-only asides — hidden from players even while presenting — and can link a saved Initiative Tracker encounter for one-click loading mid-scene',
      'Session decks now cache offline too, so players can browse past sessions even when the DM isn\'t currently hosting',
      'Pinned notes — right-click any note to pin it to the top of its section',
      'New NPCs section in the Codex: build reusable NPC statblocks with a portrait, and generate a race-flavored name procedurally instead of picking from a fixed list',
      'Added a React error boundary — a single component crashing no longer blanks the whole window',
      'Added a toast when a connected player disconnects mid-session',
      'Various fixes to note permissions and autosave behavior for read-only viewers'
    ]
  },
  {
    version: '0.5.1',
    title: 'Calendar bug fixes, initiative fairness, exhaustion, and character portraits',
    highlights: [
      'Fixed the calendar being unusable while hosting a session, and edits failing with "not connected to that session"',
      'Fixed a crash (blank window) from setting a calendar month to an extreme length, both when creating and when it happens to already be stored',
      'Fixed a crash when dragging a note folder between Party/DM/Private visibility',
      'Fixed the unread message/notification counter not clearing after opening a conversation',
      'Initiative tracker now keeps a player\'s max HP and AC in sync with their character sheet automatically',
      'Players can no longer infer monster initiative order or see exact monster initiative rolls when initiative is hidden — monster order is now shuffled per view',
      'Added an exhaustion tracker (0-6, with SRD effects) to the character sheet',
      'Added a portrait slot to the character sheet'
    ]
  },
  {
    version: '0.5.0',
    title: 'A full in-world campaign calendar',
    highlights: [
      'New Calendar tab in the DM/player side panel — a DM-built calendar with custom weekdays, months, leap days, and eras, viewable day/week/month, with a click-through day detail panel below',
      'Seasons with their own climate (temperature, rain chance, cloudiness, wind range, sunrise/sunset) — weather for any day is generated deterministically from a per-calendar seed, so the same day always has the same weather without rolling and storing it',
      'Locations can override a season\'s climate for specific months, and weather/cloudiness/rain are described in plain weather-report language ("grey, overcast", "heavy downpour") instead of raw numbers',
      'Moons with deterministic 8-phase cycles, and each season\'s sunrise/sunset drives a simple day/night indicator for the current time',
      'Full event system — one-time or repeating (yearly/monthly/weekly) events with categories, colors shown as dots on the calendar, and the option to pair an event with an existing campaign note',
      'Players get a read-only view of the same calendar — browse freely, but only the DM can edit dates, weather, or events',
      'The DM/player right-side panel now remembers which tab you had open (Players/Party, Initiative, Dice, Calendar) across mode switches and app restarts',
      'Added the ability to remove a previously-joined campaign\'s cached offline data from the player tab',
      'Backend hardening: a malformed or older-shaped stored calendar now degrades gracefully (defaults, or a blank calendar as a last resort) instead of ever crashing the window'
    ]
  },
  {
    version: '0.4.3',
    title: 'Fixed a long-standing scroll stutter across the whole app',
    highlights: [
      'Fixed a background performance bug — present since the Dice Tray was added — that made scrolling stutter everywhere (most noticeably in the Codex, notes, and character sheets), and that never went away once it started',
      'Root cause: a bug in how the DM header\'s tab strip merged note and monster tabs meant it was quietly re-rendering the entire app, over and over, forever, from the moment a campaign was opened',
      'Font/UI scaling now uses a real CSS transform instead of the browser\'s zoom, fixing a separate issue where scrolling would visibly pause and "snap" at non-default font sizes'
    ]
  },
  {
    version: '0.4.2',
    title: 'Fixed the corner menu and header becoming unreachable at larger font sizes',
    highlights: [
      'Fixed the bottom-left corner menu (and the top header) rendering past the edge of the window — and becoming unclickable — whenever font size was increased above the default, or a note was tall enough to need scrolling',
      'Root cause: the font-size setting scales the app via the browser\'s zoom, which inflates anything sized off the real window height unless it\'s explicitly compensated for — now it is, everywhere that matters (the main window, the login screen, the Codex, and modals)'
    ]
  },
  {
    version: '0.4.1',
    title: 'Messages redesign, session controls moved, and polish',
    highlights: [
      'Messages moved out of the side panels into a small button in the header, next to Friends — new messages now pop out of it for a few seconds instead of living in a persistent panel',
      'Start/Stop Hosting moved from the Friends menu into the Campaign Selector, and Leave Session into the Character Selector — both now need a second click to confirm',
      'The Messages panel remembers which tab (and which friend thread) you last had open',
      'Dice rolls now show the character who rolled instead of your account name, and the Dice tab\'s pop-up notification shows the type of dice rolled',
      'You now show up in your own Party tab, not just everyone else',
      'Fixed a "critical success" banner showing up alongside a DC failure — a natural 20 doesn\'t auto-succeed a check or save against a DC in 5e, only attack rolls',
      'A DM-forced roll\'s DC can no longer be set below 0',
      'Players connected to a campaign can no longer see monster stat blocks in the Codex (or import one into a note) — everything else in the Codex still works',
      'The app now enforces a single running instance — launching it again just refocuses the existing window',
      'The login screen now shows NoteGoblin\'s actual logo instead of a placeholder icon',
      'Various dice roll popup polish: slower, smoother tumble and reveal, no more jerky stop, and the Inspiration label sits above its icon instead of below'
    ]
  },
  {
    version: '0.4.0',
    title: 'Character sheet dice rolls, forced rolls, and a dramatic reveal',
    highlights: [
      'Ability checks, saving throws, skill checks, and attack/damage rolls on the character sheet now actually roll — click the bonus to open a dramatic roll popup, click the die to roll it, logged in the Dice Tray like any other roll',
      'Right-click a check/save/skill/attack roll button to roll with Advantage or Disadvantage instead of the default',
      'A Baldur’s Gate 3-style full-screen reveal for those rolls — random numbers flicker and brighten as the die spins, then visibly tip over from the closest flickered number to the real result, with crit/fumble callouts and a DC pass/fail badge',
      'DMs can right-click a connected player in the Players tab to force a roll — pick the check/save/skill and an optional DC, and the player gets a can’t-dismiss prompt with their own modifier already applied',
      'Right-click a die in the Dice Tray to remove one from the pool instead of only being able to add',
      'The right side panel (Dice/Players/Initiative) is now always visible for the DM, even before any campaign is open',
      'Fixed a felt input delay when scrolling anywhere in the app'
    ]
  },
  {
    version: '0.3.7',
    title: 'Fixed party chat failing with a FOREIGN KEY error in vault mode',
    highlights: [
      'Fixed "FOREIGN KEY constraint failed" when sending a party chat message with local vault file storage enabled',
      'The same underlying bug could also have hit characters and initiative in vault mode — fixed there too'
    ]
  },
  {
    version: '0.3.6',
    title: 'Messages panel polish and layout fixes',
    highlights: [
      'Fixed party chat failing with "Not connected to that session" while the DM was hosting',
      'Removed the Whispers panel — Friends already covers DM<->player messaging without the extra tab',
      'Added a Leave Session button for players, instead of only being able to wait for the DM to disconnect you',
      'Moved the version badge out of the corner it shared with the chat composer, into the header',
      'Moved notification toasts to the top-right so they stop covering the Messages panel',
      "Panel widths and the Messages split now actually save — they'd previously reset every time you switched between DM/player mode or restarted the app"
    ]
  },
  {
    version: '0.3.5',
    title: 'Friend DMs, cross-campaign whispers, and message notifications',
    highlights: [
      'Renamed the chat panel to Messages and split it into Party, Friends, and Whispers',
      'Friends: message any relay friend privately, anytime, independent of any campaign',
      "Whispers: your DM<->player history now spans every campaign you've shared with that person, each thread tagged with which campaign it came from",
      'New messages now feed the existing notification system — toast popups and the bell, same as friend requests',
      'Added unread counters on the Party/Friends/Whispers tabs, plus a "new" marker next to whichever friend or whisper thread has something unread'
    ]
  },
  {
    version: '0.3.4',
    title: 'Campaign chat',
    highlights: [
      'Added live chat, available to the DM and every player regardless of hosting — a resizable strip along the bottom of the right-side panel',
      'Party chat reaches the whole table, DM included',
      'Whispers let a player message the DM privately, and the DM message any individual player privately',
      'Chat history is saved per campaign and reloads when you reopen the panel'
    ]
  },
  {
    version: '0.3.3',
    title: 'Show your character in Discord presence',
    highlights: [
      'Player-side Discord presence now shows "Playing in <campaign> as <character>" when you have a character selected, falling back to just "Playing in <campaign>" otherwise'
    ]
  },
  {
    version: '0.3.2',
    title: 'Fix Discord Rich Presence never actually showing',
    highlights: [
      "Fixed Rich Presence never appearing — it was connecting to Discord successfully but never completing the handshake step that actually marks the connection ready to send a status"
    ]
  },
  {
    version: '0.3.1',
    title: 'Discord Rich Presence',
    highlights: [
      'Added Discord Rich Presence — your status shows "DM for <campaign>" while hosting, or "Playing in <campaign>" while connected to someone else\'s',
      'Shows a bit of goblin flavor the rest of the time instead of nothing',
      'Entirely best-effort: works only if Discord\'s desktop client is running, and never affects the app if it isn\'t'
    ]
  },
  {
    version: '0.3.0',
    title: 'Dice Tray',
    highlights: [
      'Added a shared Dice Tray — labeled buttons roll any number of any standard die (d4–d100) plus a modifier, available to the DM and every player',
      'Every roll appears in a live log shared by the whole table, showing who rolled, the formula, the total, and the full per-die breakdown',
      'Added a private-roll option — everyone else sees that you rolled, but the actual result stays visible only to you',
      'Notes now support inline dice rolls — write `dice: 2d6 + 3` as inline code and it becomes a clickable roll button, in both the live-preview editor and Preview, logged to the same shared tray',
      'All tabs in the DM and player header strips (including the new enemy statblock tabs) can now be dragged into any order, not just notes',
      'Widened the Initiative tracker’s HP/AC fields so larger numbers no longer get clipped',
      'The Party/Dice/Initiative panel is now available to players immediately, instead of only after joining a campaign'
    ]
  },
  {
    version: '0.2.9',
    title: 'Enemy tabs, statblock spacing, and more class feature fixes',
    highlights: [
      'Statblocks in notes no longer render with huge phantom gaps between every line, and are capped to a sensible width',
      'Clicking an enemy in the Initiative tracker opens its statblock in its own tab, so the DM can have several open at once',
      'Favored Enemy and Natural Explorer no longer show up for non-Ranger classes leveling up',
      'Magic Initiate now actually auto-enables spellcasting when taken from the level-up popup, not just from the Features tab',
      "Barbarian's Primal Champion now raises Strength and Constitution to 24",
      'Bard Magical Secrets is a real chooser — learn 2 spells from any class at your castable level, free of your normal cap',
      'Cleric Turn Undead and Monk Flurry of Blows/Patient Defense/Step of the Wind are now usable actions, and Divine Smite also appears on the Actions tab',
      "Fixed Channel Divinity options (Sacred Weapon, Turn the Unholy, Preserve Life) being hidden behind an incorrect either/or choice",
      'Favored Enemy: Humanoids now lets you name the two specific races',
      'Natural Explorer shows its full benefit text for every terrain, not just Arctic',
      "Fixed the level-up popup showing nothing for Ranger archetype features (Hunter's entire kit is choice-based, and the popup had no chooser for that shape at all)"
    ]
  },
  {
    version: '0.2.8',
    title: 'Reactions, actions restructure, and class feature fixes',
    highlights: [
      'Reactions granted by a subclass (not just the base class) now show up on the Reactions tab',
      'Added a Reckless Attack toggle, and broadened the Attacks list to include save-based damaging cantrips (Acid Splash, Poison Spray)',
      'Magic Initiate is now a real chooser — pick your spellcasting ability plus cantrips/spell from the Cleric/Druid/Wizard list, auto-enabling spellcasting if needed',
      "The Spells tab's \"+ Add Spell\" picker now restricts to your own class's spell list",
      'Wild Shape now states its actual beast restrictions per level and becomes unlimited at 20th level',
      'Circle of the Land now actually grants its circle spells once your terrain and level qualify',
      "Added the Champion's Additional Fighting Style pick at 10th level",
      "Monk's Unarmored Movement now increases speed, and Barbarian/Monk Unarmored Defense now affects AC",
      'Added real Ranger Favored Enemy and Natural Explorer choosers, in Features and the level-up popup',
      'Sneak Attack now shows its actual scaling dice and a fuller description',
      'Renamed the Attacks tab to Actions, adding Bonus Actions and Class Resources sections alongside it'
    ]
  },
  {
    version: '0.2.7',
    title: 'Added this changelog',
    highlights: [
      'The version number in the bottom-right corner is now clickable and opens a "What\'s new" changelog',
      'Backfilled the changelog with every release back to 0.1.0'
    ]
  },
  {
    version: '0.2.6',
    title: 'Codex import in notes, character join prompt, and UI polish',
    highlights: [
      'Restored the "Import from Codex" statblock picker in the note toolbar, with larger toolbar icons',
      'Renamed the Bestiary launcher to Codex',
      'Joining a session with multiple characters now prompts you to pick one',
      'The bottom-left character switcher no longer reverts to "Add character" when viewing a note',
      'Swapped the Constitution ability icon for the Charisma heart shape',
      'Removed the stray dash placeholder on empty Resistances/Vulnerabilities/Immunities rows'
    ]
  },
  {
    version: '0.2.5',
    title: 'SRD Codex, level-up detail, reactions, and warlock/wizard choosers',
    highlights: [
      'Expanded the Bestiary into a full Codex — Monsters, Equipment, Spells, and Magic Items with real search and filters',
      'Rebuilt the level-up popup to separate every reward into its own section, including subclass features',
      'Added a Reactions tab (known reaction spells plus SRD class features that spend one)',
      'Damage-dealing cantrips now list as attacks in the Combat panel',
      'Added real SRD Eldritch Invocations, Mystic Arcanum, and Wizard Spell Mastery/Signature Spells choosers',
      'Fixed Font of Inspiration recharge, missing ASI slots on combined class-table rows, stale ability scores in the ASI chooser, unlimited cantrip adding, and rest buttons not resetting class resources'
    ]
  },
  {
    version: '0.2.4',
    title: 'Initiative tracker, encounter builder, and bestiary integration',
    highlights: [
      'Added a live-synced initiative tracker with auto-populated players and a play mode',
      'Added a player-facing initiative view showing injury bands instead of exact monster stats',
      'Added an encounter builder with SRD difficulty math and saved encounters',
      'Notes can import a statblock from the Bestiary or save a rendered one back to it',
      "Fixed Obsidian's ![[image]] embed syntax not rendering",
      'Fixed folder expand/collapse state not persisting across restarts',
      'Added a back button for offline campaign snapshots'
    ]
  },
  {
    version: '0.2.3',
    title: 'Fix "DM hasn\'t started a session" for vault-mode campaigns',
    highlights: [
      "Fixed vault-mode (local file storage) campaigns failing to mark themselves active, which blocked every player join",
      'Migrated existing host databases in place to apply the fix'
    ]
  },
  {
    version: '0.2.2',
    title: 'Surface silent active-campaign sync failures',
    highlights: [
      'Active-campaign sync failures are now logged instead of failing silently',
      'Added temporary diagnostics to trace a live join issue between DM and players'
    ]
  },
  {
    version: '0.2.1',
    title: 'Attacks, AC, advantage tracking, and notes-editor fix',
    highlights: [
      'Correct attack ability rules (ranged/thrown/finesse/melee) with distinct to-hit/damage display',
      'Working Rage-style resource activation and fixed AC calculation',
      'Feat-driven speed/initiative bonuses and resistances/vulnerabilities tracking',
      'Extended the advantage/disadvantage system across checks, saves, and attacks',
      'Fixed a CodeMirror crash that had broken markdown rendering (tables, statblocks) in the notes editor',
      'Reworked the right panel for players'
    ]
  },
  {
    version: '0.2.0',
    title: 'Major character sheet overhaul',
    highlights: [
      'Automatic class/subclass features, ASI, Fighting Style, feats, and racial traits shown as hoverable cards',
      'Added a level-up popup as a shortcut for the same choices',
      'Divine Smite is now a real resource with a cast button that spends a spell slot',
      "Equipping a weapon or armor now drives Combat's Attacks list and AC automatically",
      'Added a weight tracker and auto-granted starting gear on character creation',
      'Armor Stealth disadvantage and Strength-requirement speed penalties now apply automatically',
      'Class Table now shows full 1-20 progression',
      'Added offline campaign snapshots — a previously joined campaign stays browsable (read-only) when the DM isn\'t hosting',
      'Added the Bestiary, an SRD-5.1 monster browser',
      'Added SRD-based subclass features and feats data, wired into character creation and level-up',
      'Statblocks and tables now render live while writing, not just in preview'
    ]
  },
  {
    version: '0.1.6',
    title: 'Statblocks, word count, fonts, and real image files in the vault',
    highlights: [
      'Added statblock rendering — a ```statblock code block renders as a formatted D&D card in note previews',
      'Added a word count display on the note editor (current note and campaign total)',
      'DM can now rename or delete a campaign from the switcher',
      'Added font selection to Appearance settings',
      'Vault-stored campaigns can now reference real image files on disk, not just pasted images',
      'Fixed multi-select delete, wikilink navigation reusing the current tab, and open tabs not persisting across restarts'
    ]
  },
  {
    version: '0.1.5',
    title: 'Private-note fixes and DM folder authority',
    highlights: [
      'Fixed a database constraint that blocked players from creating private notes',
      'DM can now move and delete folders, not just notes',
      'Re-inviting a player who left no longer gets stuck on "Invited"',
      'Folder delete now uses an in-app confirmation instead of a native browser dialog',
      'Admin panel: inline account editing (display name, password reset)'
    ]
  },
  {
    version: '0.1.4',
    title: 'Private notes, drag-and-drop images, and local vault storage',
    highlights: [
      'Added a third note visibility tier: Private (author-only, not even the DM can see it)',
      'Notes now support dragging an image file straight onto the editor',
      'Added opt-in local file storage for campaigns, Obsidian-style — notes live as real files on disk',
      "Fixed the DM's move/delete permissions, live character-sheet viewing, and importing notes authored outside the app",
      'Fixed a settings popover z-index bug and character sheet edits dropped by the autosave debounce'
    ]
  },
  {
    version: '0.1.3',
    title: 'Live character sheet sync and real read-only enforcement',
    highlights: [
      "Fixed the DM's character sheet viewer freezing at a snapshot instead of updating live",
      'Read-only notes are now properly enforced at the editor level, not just visually',
      "DM can now edit any shared note's content in their own campaign",
      'Version badge moved to the bottom-right corner'
    ]
  },
  {
    version: '0.1.2',
    title: 'Show the app version',
    highlights: ['Added the running app version as a small corner label, to confirm updates actually applied']
  },
  {
    version: '0.1.1',
    title: 'Fix the relay connection never recovering',
    highlights: [
      'Fixed the relay WebSocket never reconnecting after a drop (wifi blip, sleep/wake) — added auto-reconnect and an idle keepalive ping',
      'GitHub releases now publish directly instead of as drafts, so the auto-updater can actually see them'
    ]
  },
  {
    version: '0.1.0',
    title: 'First release',
    highlights: [
      'Notes with an Obsidian-style markdown live editor, wikilinks, and image pasting',
      'DM console and character creator/character sheets',
      'Migrated from LAN hosting to an internet-based Friends menu with a relay server — live sync, presence, and session hosting from anywhere',
      'Custom window chrome, multiple test accounts, DM-controlled active campaign',
      'Relay account admin panel and sign-out flow',
      'Auto-update via GitHub Releases, and DM/Player mode locking while a session is active'
    ]
  }
]
