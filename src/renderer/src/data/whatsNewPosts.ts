import canvasShot from '../assets/whatsnew/0.10.0/canvas.jpg'
import menuShot from '../assets/whatsnew/0.10.0/menu.jpg'
import statblockShot from '../assets/whatsnew/0.10.0/statblock.png'
import sessionsShot from '../assets/whatsnew/0.10.0/sessions.jpg'
import editorShot from '../assets/whatsnew/0.10.0/editor.jpg'
import cuesShot from '../assets/whatsnew/0.11.1/cues.jpg'
import encountersShot from '../assets/whatsnew/0.11.1/encounters.jpg'
import woundsShot from '../assets/whatsnew/0.11.1/wounds.png'
import hiddenShot from '../assets/whatsnew/0.11.2/hidden.png'
import questsShot from '../assets/whatsnew/0.12.0/quests.jpg'
import handoutShot from '../assets/whatsnew/0.12.0/handout.jpg'
import searchShot from '../assets/whatsnew/0.12.0/search.jpg'
import presenterShot from '../assets/whatsnew/0.12.0/presenter.jpg'
import backlinksShot from '../assets/whatsnew/0.12.0/backlinks.jpg'
import encountersTabShot from '../assets/whatsnew/0.12.0/encounters.jpg'
import canvasShot012 from '../assets/whatsnew/0.12.0/canvas.jpg'
import browserShot from '../assets/whatsnew/0.13.0/browser.jpg'
import tablesShot from '../assets/whatsnew/0.13.0/tables.jpg'
import noteMenuShot from '../assets/whatsnew/0.13.0/menu.jpg'
import questsShot013 from '../assets/whatsnew/0.13.0/quests.jpg'
import cuesShot013 from '../assets/whatsnew/0.13.0/cues.jpg'
import loaderShot from '../assets/whatsnew/0.13.0/loader.jpg'
import worldMapShot from '../assets/whatsnew/0.14.0/worldmap.jpg'
import reputationShot from '../assets/whatsnew/0.14.0/reputation.jpg'
import stashShot from '../assets/whatsnew/0.14.0/stash.jpg'
import orderShot from '../assets/whatsnew/0.14.0/order.jpg'
import propsShot from '../assets/whatsnew/0.15.0/props.png'
import lightsShot from '../assets/whatsnew/0.15.0/lights.png'
import scenesShot from '../assets/whatsnew/0.15.0/scenes.png'
import plannerShot from '../assets/whatsnew/0.17.0/planner.jpg'

export interface WhatsNewSection {
  heading: string
  body: string
  /** A screenshot (an imported asset). */
  image?: string
  caption?: string
}

/**
 * A version's "What's new" written up as a short post — an intro, then a
 * section per feature with a screenshot. Shown in the What's New box (see
 * features/shell/WhatsNew.tsx) for that version instead of its changelog
 * bullet points. A version without a post just shows its bullets.
 */
export interface WhatsNewPost {
  version: string
  title: string
  intro: string
  sections: WhatsNewSection[]
}

/** Newest first. Each version's post shows once you're running that version (it needs a CHANGELOG entry too). */
export const WHATS_NEW_POSTS: WhatsNewPost[] = [
  {
    version: '0.25.3',
    title: 'Your music, actually playing',
    intro: 'A fix for music added on another computer.',
    sections: [
      {
        heading: 'No more silent songs',
        body: 'Songs and sounds you added on one computer could show up on another, in the right moods, and say they were playing while making no sound: the song was listed, but its file had never reached that computer. Now any song whose file is missing is downloaded from your account again, so it plays. The first time, it may take a minute while your songs come down.'
      }
    ]
  },
  {
    version: '0.25.2',
    title: 'Easier on touch, and music that follows you',
    intro: 'A few fixes for tablets, phones and anyone with more than one computer.',
    sections: [
      {
        heading: 'Never stuck zoomed in',
        body: 'On a tablet, two fingers now zoom and pan the canvas wherever they land, even on top of a box. If a tool fills the whole screen, pinch it smaller or slide it away as you would the canvas. And double-tap any box’s title bar to zoom right in to it; double-tap again to see everything.'
      },
      {
        heading: 'Scenes on your phone',
        body: 'While you present on a phone, the presenter is now a slim strip above the scene instead of sitting on top of it, so the scene’s setup and its first lines are always in view. Its music buttons sit in one row you can scroll sideways.'
      },
      {
        heading: 'Your music on every computer',
        body: 'Songs and sounds you add on one computer used to reach your others only when they next started up. Now the app checks again whenever you come back to it, and every few minutes, so music added on your laptop is ready on your desktop by the time you sit down.'
      }
    ]
  },
  {
    version: '0.25.1',
    title: 'Tidier scenes',
    intro: 'A small one: scenes get out of the way of your writing.',
    sections: [
      {
        heading: 'Scene setup, folded away',
        body: 'The top of every scene used to be three tall columns of cards. Now it’s one small Scene setup panel: a line for each encounter (who’s in it and its XP) and each song (its mood, track and a button to listen), with who can read the scene underneath. Click its heading and it folds away to a single line saying what’s set, so the scene’s words come first. Your choice holds for every scene.'
      },
      {
        heading: 'Your species for your NPCs',
        body: 'Homebrew species from your content packs now show in the NPC editor and in the Codex’s species filter for NPCs, beside the built-in ones.'
      }
    ]
  },
  {
    version: '0.25.0',
    title: 'Fights that run themselves',
    intro: 'Less bookkeeping in a fight, loot when it’s over, NPCs you can keep in your head, and a record of every session.',
    sections: [
      {
        heading: 'Apply a roll',
        body: 'Every damage or healing roll in the dice tray has an Apply button. Press it, choose full, half, double or none, then click whoever it hits: a creature in the turn order or a token on the battle map. It stays picked, so a fireball can be applied to everyone it caught, until you press Esc. If the target was concentrating, it asks for their Constitution save: a player gets the roll on their screen, and a monster rolls it for you.'
      },
      {
        heading: 'Conditions that wear off',
        body: 'When you give someone a condition, say how long it lasts: some rounds, until the end of its next turn, a minute, ten minutes, or until the start of someone’s turn. The chip shows a clock and the rounds left, they count down as turns pass, and the condition comes off by itself when it runs out, with a note and an Undo in case you wanted it to stay.'
      },
      {
        heading: 'Spell areas that ask for saves',
        body: 'Place a cone, sphere, line or cube on the battle map and its options list everyone inside it. Ask for saves picks the ability and DC: players inside are asked to roll, monsters roll from their statblock, and each shows Passed or Failed. Pair it with Apply a roll for half damage on a save.'
      },
      {
        heading: 'Loot, rolled for you',
        body: 'The party stash has a Roll loot button. It rolls coins and a chance at magic items, scaled to the fight you just ran, from NoteGoblin’s own treasure tables. Change the coins, drop or re-roll items, then send it all to the stash in one go.'
      },
      {
        heading: 'NPC quick cards',
        body: 'NPCs in the Codex now have a quick card: their hook, voice and mannerisms, what they want, what they’re hiding, where they’re found and the notes about them. Write [[Name]] in a note and it opens their card. Stuck for one? Describe them in a line, press Fill it in, and the goblin drafts the rest for you to keep or change. Show to players sends the card without its secrets.'
      },
      {
        heading: 'A log of every session',
        body: 'While you host, NoteGoblin writes the session down: who came and which characters they played, the scenes you showed, the fights you ran and who went down, and everyone’s dice, natural 20s and 1s included. The Session log box lists your past sessions with totals across them all, and players can read it too, with their own rolls.'
      },
      {
        heading: 'And a random song',
        body: 'The music player has a Random song button for when you just want something to play: any song, from any mood, your own included.'
      }
    ]
  },
  {
    version: '0.24.6',
    title: 'Made for fingers',
    intro: 'Touch screens get the controls a mouse has, and reputation gets ranges of its own.',
    sections: [
      {
        heading: 'Pinch and drag',
        body: 'Pinch to zoom on the battle map and the world map, and move two fingers to pan. To drag a note, an initiative row, a tab or a prop, hold it until it’s outlined, then move it. Lift without moving to get its menu instead.'
      },
      {
        heading: 'Numbers you can type',
        body: 'Number boxes no longer snap to 0 when you clear them, so you can type a fresh number, or a minus one, on a touch keyboard.'
      },
      {
        heading: 'Reputation on your own scale',
        body: 'Custom levels set their own range: where the lowest level starts is the bottom, and the new Highest standing box is the top. The − and + buttons and the meter follow it. Under each tracker only the newest three changes show, with the rest a tap away.'
      },
      {
        heading: 'The goblin remembers',
        body: 'The goblin keeps your chat for each campaign you run and each character you play, so it’s still there after a reload. New chat clears it.'
      }
    ]
  },
  {
    version: '0.24.5',
    title: 'Classic, caught up',
    intro: 'The classic layout gets the tools the canvas has had to itself.',
    sections: [
      {
        heading: 'New tools in the classic layout',
        body: 'Quests, Reputation, the World Map, the Session Timer and the Browser now open from buttons in the top bar of the classic layout. As a player you also get the DM’s handouts, new quest notices and quest rewards there.'
      },
      {
        heading: 'Classic for DM, player, or both',
        body: 'Settings → Appearance has a classic layout switch for DM mode and another for player mode, so you can run your table on the canvas and play on the classic screen, or the other way round.'
      }
    ]
  },
  {
    version: '0.24.4',
    title: 'Your music, on any screen',
    intro: 'Your own music in the web app, and fixes for smaller screens.',
    sections: [
      {
        heading: 'Your music and sounds in the web app',
        body: 'Music and sound effects you added on the desktop now show up and play in the web app, in the same moods and Sound Board categories. When you play one of your songs to the table from the web, your players hear it too.'
      },
      {
        heading: 'Fades on iPad and iPhone',
        body: 'Songs now fade into each other on iPads and iPhones instead of cutting in at full volume, and the volume slider works there too.'
      },
      {
        heading: 'Small screens',
        body: 'The radial menu shrinks to fit on a phone held sideways, and the session planner and Messages stay on screen on small windows.'
      }
    ]
  },
  {
    version: '0.24.3',
    title: 'Sync, for real this time',
    intro: 'The fix that makes the last few releases’ syncing actually reach you.',
    sections: [
      {
        heading: 'Your campaigns, on every device',
        body: 'Each device keeps its own name for you, and the web app was turning away campaigns written under your desktop’s. It now recognises you either way, so notes, session decks, battle maps and the rest go back and forth between the desktop and the web app.'
      }
    ]
  },
  {
    version: '0.24.2',
    title: 'Tidy across devices',
    intro: 'More fixes for using NoteGoblin on more than one device.',
    sections: [
      {
        heading: 'Campaigns kept as files',
        body: 'If you keep your campaigns as files on your computer, their session decks, battle maps, quests and the rest now sync with the web app and your other devices, just like everyone else’s.'
      },
      {
        heading: 'Deleted means deleted',
        body: 'Delete a campaign or a character on one device and it goes from your others too, instead of hanging around there.'
      },
      {
        heading: 'Zooming on iPad and iPhone',
        body: 'Zooming the canvas on an iPad or iPhone keeps the text inside each box the right size, so nothing spills out.'
      }
    ]
  },
  {
    version: '0.24.1',
    title: 'Everything where you left it',
    intro: 'Fixes for keeping your devices in step, and for tablets.',
    sections: [
      {
        heading: 'Both devices, both open',
        body: 'With a campaign open on the web app and the desktop at once, each now picks up what the other changed within half a minute. If you changed things on both, both sets of changes are kept.'
      },
      {
        heading: 'Your characters follow you',
        body: 'Log in on a new computer and your characters are there. A device that hadn’t caught up can no longer save an older copy of a sheet over a newer one.'
      },
      {
        heading: 'Messages and tablets',
        body: 'Messages shows the whole conversation as soon as you open it. On iPads and phones, text in boxes no longer grows and spills out when you zoom the canvas.'
      }
    ]
  },
  {
    version: '0.24.0',
    title: 'Your class features, ready to use',
    intro: 'Thanks to a player who mapped out everything that was missing, far more of your character’s features now work from the sheet.',
    sections: [
      {
        heading: 'Press the button',
        body: 'Over 60 features across every class, nine subclasses and four species now show up as actions with their uses tracked: Second Wind heals you, Action Surge spends its charge, Lay on Hands draws from its pool, Cutting Words spends Bardic Inspiration, and so on.'
      },
      {
        heading: 'Switch it on',
        body: 'Features you turn on for a while, like Brutal Strike, Steady Aim, Innate Sorcery, Sacred Weapon, Superior Defense and Dragon Wings, are now toggles that add their damage, advantage or bonus while they’re on.'
      },
      {
        heading: 'More choices',
        body: 'Pick Blessed Strikes for a cleric, Elemental Fury for a druid, Fiendish Resilience for a Fiend warlock and a Giant Ancestry for a goliath. Circle of the Land druids get their land’s resistance from Nature’s Ward at level 10.'
      }
    ]
  },
  {
    version: '0.23.1',
    title: 'Every session, on every device',
    intro: 'Two fixes for playing across the web and the desktop.',
    sections: [
      {
        heading: 'Nothing left behind',
        body: 'If a campaign was already on both the web app and the desktop, its session decks and battle maps could stay on whichever device made them. Now the first time each device syncs, it puts both together: decks from either side are kept, and where both changed the same thing the newer one wins.'
      },
      {
        heading: 'No more surprise zoom',
        body: 'On a phone or tablet, tapping a text box in the web app no longer zooms in and leaves the top and bottom bars out of reach.'
      }
    ]
  },
  {
    version: '0.23.0',
    title: 'Run your table from anywhere',
    intro: 'Your campaigns now go wherever you do, and NoteGoblin is easier to use with a finger.',
    sections: [
      {
        heading: 'DM from the web app',
        body: 'Switch to DM Mode in the web app to make, run and host campaigns, just like on the desktop. Your friends join the same way they always have. Keep the tab open while you host, and use one NoteGoblin tab at a time.'
      },
      {
        heading: 'Your whole campaign, on every device',
        body: 'Battle maps, quests, world maps, the party stash, collections, reputation, vehicles, the calendar and session decks now follow your account along with your notes. Change something on one device and it’s there on the next one a few seconds later.'
      },
      {
        heading: 'Picks up where you left off',
        body: 'Saved layouts come with you to your other devices, and NoteGoblin reopens the campaign and character you had open last instead of the first one in the list.'
      },
      {
        heading: 'The radial menu',
        body: 'Hold right-click on the canvas and a wheel of tools fans out around your pointer, grouped and coloured like the toolbar. Slide onto a group to open it and let go on a tool to open it there. A quick right-click still brings up the usual menu.'
      },
      {
        heading: 'Made for tablets',
        body: 'Pinch to zoom the canvas, long-press for the radial menu, and grab boxes by bigger handles. Buttons that only appeared on hover are always there on a touch screen, and the toolbar fits a tablet held upright.'
      }
    ]
  },
  {
    version: '0.22.0',
    title: 'The goblin reads your notes',
    intro: 'The goblin has learned to read, and it has opinions about your notes.',
    sections: [
      {
        heading: 'Scan a note',
        body: 'Every note and session scene has a little goblin in its toolbar. Click it and the goblin underlines what needs a look: a monster with no stats, a check with no DC, a thread that could be a quest, a fight with nobody in it. Click an underline for its tip, then apply its fix, save its fight, add its quest or dismiss it. On a scene it also checks how the scene will run. Players can scan their own notes too.'
      },
      {
        heading: 'A goblin that does things',
        body: 'Replies now appear as the goblin writes them. Ask it to build a fight, draft an NPC, add a quest or change the party’s standing, and it drafts it for you to approve with one click. Roll the dice in a reply, copy it, or add it to your note, and ask for a “Previously…” recap of your last session.'
      },
      {
        heading: 'Reputation, your way',
        body: 'Track standing that isn’t with a faction, like a town’s mood or a rival, and name the levels of standing yourself, for the whole campaign or one tracker.'
      },
      {
        heading: 'Links that follow a rename',
        body: 'Rename a note other notes link to and NoteGoblin asks whether to update those links too.'
      },
      {
        heading: 'Smoother on the canvas',
        body: 'Two-finger panning keeps going when your pointer drifts over a box or map, zooming a map no longer zooms the canvas too, and hover tips wait for your pointer to stop instead of popping up as you sweep past.'
      }
    ]
  },
  {
    version: '0.21.0',
    title: 'Meet the goblin',
    intro: 'A small helper has moved into the corner of your canvas.',
    sections: [
      {
        heading: 'The goblin assistant',
        body: 'Click the goblin in the bottom-right corner, or press Ctrl+G, and ask about a spell, a rule, a monster or your homebrew, or whether a fight is fair for your party. Pressed for ideas? Stuck? asks you a few questions about the note you have open. You can turn the goblin off in Settings → Appearance.'
      },
      {
        heading: 'A goblin for players',
        body: 'Players get the goblin too: rules, spells, their own homebrew, and advice from their quests and open note on what to try next. It keeps the DM’s secrets, so no monster stats and no guessing at the plot.'
      },
      {
        heading: 'A tidier toolbar',
        body: 'The tools along the bottom are now grouped into Campaign, Table, Sound, Lookup and Social. Click a group to see its tools, and dots show which are open. The dice roller now lives under Table.'
      },
      {
        heading: 'Looks and sounds',
        body: 'Hover tips now use your colours and font. Settings → Sound has separate volumes for music and ambiance, sound effects and the interface, plus small sounds for clicks and menus you can switch off. In the planner, the time under your pointer shows beside it as you mark busy times or propose a session.'
      }
    ]
  },
  {
    version: '0.20.0',
    title: 'Your homebrew, everywhere',
    intro: 'Your packs now go where you go.',
    sections: [
      {
        heading: 'One library, every device',
        body: 'Your homebrew pack library is now kept in your account. Open the desktop app once and your packs go up; sign in on the web app or another computer and they’re there. Import, edit or remove a pack anywhere and the change follows you.'
      },
      {
        heading: 'Packs on the web',
        body: 'The web app can now import and export packs, edit them in the Homebrew Workshop and remove them. Characters built with your homebrew work there too, at the table or not.'
      },
      {
        heading: 'Private notes, once',
        body: 'After 0.19.2 moved private notes into characters, some showed twice, and deleting the extra copy said “Note not found”. Each note now shows once, and a leftover copy deletes cleanly.'
      }
    ]
  },
  {
    version: '0.19.2',
    title: 'Your notes, your quests',
    intro: 'More of your game is yours, at the table or not.',
    sections: [
      {
        heading: 'Private notes go with your character',
        body: 'Your private notes are now kept with the character you play, not on the DM’s computer. Write them between sessions, even offline, and they’re there next time you sit down. Notes you already have move over by themselves the next time you join the table. The DM never sees them.'
      },
      {
        heading: 'Quests of your own',
        body: 'Players can add their own quests to the Quests tab, for whatever your character is chasing on the side. Only you see them.'
      },
      {
        heading: 'Notes in, by the armful',
        body: 'Drag .md or .txt files from your computer onto a notes section, or straight onto a folder, and each becomes a note. And dragging several selected notes or folders now moves them all.'
      }
    ]
  },
  {
    version: '0.19.1',
    title: 'Everyone at the table sees the same thing',
    intro: 'Fixes from our first nights playing online.',
    sections: [
      {
        heading: 'One fight, the same everywhere',
        body: 'Changing a player’s hit points in the fight no longer makes them flicker back and forth. Conditions and death saves now go both ways between the DM’s tracker and your sheet. And if your character uses your own homebrew pack, your sheet now brings it to the table, so the DM sees the same AC and hit points you do.'
      },
      {
        heading: 'Connections that come back',
        body: 'If your connection drops, NoteGoblin reconnects by itself and catches you up: the fight, the music, the scene and the chat. If the DM’s connection drops, the table waits a couple of minutes for them instead of ending the game. And the DM’s fight survives closing the app, initiative and all.'
      },
      {
        heading: 'Enemies keep their secrets',
        body: 'Players no longer see how hurt an enemy is, not on the map, not when they point at it, and not in the turn order. You only see that it’s down.'
      }
    ]
  },
  {
    version: '0.19.0',
    title: 'The 2024 rules for spells, monsters and magic items',
    intro: 'The Codex catches up with the 2024 rules.',
    sections: [
      {
        heading: 'Spells, monsters and magic items, updated',
        body: 'Classes, species, backgrounds and feats already followed the SRD 5.2.1. Now spells, monsters and magic items do too. Spells read as they do in the 2024 rules and roll the new dice (Cure Wounds heals 2d8, Spiritual Weapon grows every slot level), and 20 new ones join, from Sorcerous Burst to Summon Dragon. Monsters have the new statblocks, with Bonus Actions, an Initiative line and their resistances, and their attacks still roll with a click.'
      },
      {
        heading: 'Nothing you made breaks',
        body: 'Some names changed in the 2024 rules: the goblin is a Goblin Warrior, Branding Smite is Shining Smite. Anything you saved keeps working, because the new version simply takes the old one’s place in your encounters, your characters’ spells and your inventory. The handful the 2024 rules dropped, like the Drow and the Orc, are still in the Codex, marked “(2014)”.'
      },
      {
        heading: 'Hit points everyone can see',
        body: 'When a player changed their hit points on their sheet, the other players’ initiative trackers sometimes didn’t follow, if the DM had the Initiative box closed. Now every change reaches everyone at the table, whatever the DM has open.'
      }
    ]
  },
  {
    version: '0.18.2',
    title: 'One app on your phone',
    intro: 'The web app is the only NoteGoblin for your phone now.',
    sections: [
      {
        heading: 'Swap your Home Screen icon',
        body: 'The old viewer is gone, and its address opens the web app. If you added the viewer to your Home Screen, that icon can’t show notifications any more: remove it, open relay.notegoblin.uk/app in Safari, tap Share, then Add to Home Screen, and open NoteGoblin from the new icon. Then open Settings, choose Notifications and turn them on.'
      },
      {
        heading: 'Blocked on iPhone?',
        body: 'If your iPhone says notifications are blocked, NoteGoblin now tells you where to fix it: the iPhone’s Settings, then Notifications, then NoteGoblin, and turn on Allow Notifications.'
      }
    ]
  },
  {
    version: '0.18.1',
    title: 'NoteGoblin on your phone',
    intro: 'The web app is at home on a phone now, and it takes over from the old viewer.',
    sections: [
      {
        heading: 'Made for a small screen',
        body: 'On a phone, NoteGoblin shows one box at a time, filling the screen. The boxes you have open sit as tabs along the top, so you can flick between your sheet, the party and the chat, and your tools sit in a bar along the bottom. Settings, notifications, Messages and the session planner all fit the narrow screen too.'
      },
      {
        heading: 'Notifications from the app',
        body: 'Open Settings and choose Notifications to turn them on for your phone or browser. On iPhone, add NoteGoblin to your Home Screen first (Share, then Add to Home Screen) and turn them on from there. Tapping one opens the app.'
      },
      {
        heading: 'Goodbye, viewer',
        body: 'The read-only phone viewer has made way for the full app: its old address takes you to relay.notegoblin.uk/app, and if you turned on notifications in it, they keep coming.'
      }
    ]
  },
  {
    version: '0.18.0',
    title: 'Play in your browser',
    intro: 'A friend without the app can now join your game from any browser.',
    sections: [
      {
        heading: 'NoteGoblin, no install',
        body: 'Open relay.notegoblin.uk/app in a browser and log in with your NoteGoblin account. It’s the same app as on your computer: join a friend’s game from the Friends menu, then read the party’s notes, chat, roll dice, set your initiative, move your token on the battle map, follow quests and handouts, and answer the session planner. The phone viewer has a Play in your browser link too.'
      },
      {
        heading: 'Your characters come with you',
        body: 'Character sheets are kept with your account, so the ones you make in the browser are the ones you see in the app, and the other way round. Changes save a moment after you stop.'
      },
      {
        heading: 'What still needs the app',
        body: 'The browser version is for players. Running a campaign and hosting a session need the desktop app, since your campaigns live on your computer, and so do homebrew packs, offline copies of campaigns and your own songs and sounds. Anything that needs the app says so.'
      }
    ]
  },
  {
    version: '0.17.4',
    title: 'Notifications on a sleeping Android phone',
    intro: 'A fix for Android phones.',
    sections: [
      {
        heading: 'Through while it sleeps',
        body: 'On some Android phones, notifications only turned up once the browser was opened again. NoteGoblin now marks them as urgent, so they wake the phone and arrive straight away. If yours still waits, set your browser’s battery use to Unrestricted in Settings, and on a Samsung take it off the sleeping apps list.'
      }
    ]
  },
  {
    version: '0.17.3',
    title: 'Notifications that say what happened',
    intro: 'Your phone tells you what’s going on now, not just that something did.',
    sections: [
      {
        heading: 'A summary in every notification',
        body: 'A message shows its first line. A session time someone proposes, suggests or books shows when, in your phone’s own time zone: “Sam suggested Fri 20 Nov, 19:00”. Party chat shows who said what. The notification is encrypted for your phone alone on its way there, so nobody in between can read it.'
      },
      {
        heading: 'Quests, rewards and handouts',
        body: 'When the DM shares a new quest, players get a notification with its name and who gave it; when a shared quest is done or fails, they hear about that too. A quest reward says what each of you got, and a handout says what you’ve been shown. These come from the DM’s app, so the DM needs to be on this version.'
      },
      {
        heading: 'iPhones, fixed',
        body: 'Some iPhones weren’t getting notifications at all: Apple was turning them away. They get through now, with nothing for you to turn on again.'
      }
    ]
  },
  {
    version: '0.17.2',
    title: 'Party chat on your phone',
    intro: 'Phone notifications now cover the table’s chat too.',
    sections: [
      {
        heading: 'Every ping, on your phone',
        body: 'With notifications turned on in the phone viewer, you now hear about party chat and whispers at the table as well as friend requests, invites, messages and the session planner. Party chat reaches everyone at the table but whoever said it; a whisper reaches the person it was for. As before, a notification says who and where, never what was said. Table chat goes through the DM’s app, so it needs the DM to be on this version.'
      },
      {
        heading: 'A buzz every time',
        body: 'When the same person messaged twice, the second notification used to quietly replace the first. Now it buzzes again, so you don’t miss the follow-up.'
      },
      {
        heading: 'A tighter relay',
        body: 'We closed a gap that let anyone send notifications or live updates to an account without signing in. Only NoteGoblin itself can send them now.'
      }
    ]
  },
  {
    version: '0.17.1',
    title: 'Notifications on your phone',
    intro: 'Your phone can tell you when a friend wants to play now, even when NoteGoblin is closed.',
    sections: [
      {
        heading: 'Turn them on',
        body: 'Open the viewer on your phone (relay.notegoblin.uk/viewer), log in, and tap Turn on in the Notifications card at the top. Allow them when your phone asks. From then on you get friend requests, session invites, messages and every session planner ping: asked to a plan, a new time suggested, a session booked or called off. Tap one to open the viewer.'
      },
      {
        heading: 'On iPhone',
        body: 'iPhones only allow notifications from apps on the Home Screen. In Safari, tap Share, then Add to Home Screen, open NoteGoblin from your Home Screen, and turn them on there. The card tells you if you need to.'
      },
      {
        heading: 'What they say',
        body: 'Who and what, never the words of a message: “Sam whispered you”, not what Sam said. Logging out of the viewer turns notifications off on that phone, and Turn off does the same any time.'
      }
    ]
  },
  {
    version: '0.17.0',
    title: 'A session planner',
    intro: 'The hardest part of any campaign is getting everyone round the same table. Now NoteGoblin helps with that too.',
    sections: [
      {
        heading: 'Plan a session',
        body: 'There’s a new calendar button in the top bar, just left of Messages. Click Plan a session, pick the campaign, and its players (and whoever runs it) are asked for you, as long as they’re your friends. Add a few times by day and hour, then click Ask them. Everyone asked gets a notification, says yes, maybe or no to each time, and you book the one that works. Booked sessions can go straight into Google, Outlook or Apple Calendar, and NoteGoblin reminds you the day before and the hour before.',
        image: plannerShot,
        caption: 'The month on the left, a day laid out underneath, and your plans on the right.'
      },
      {
        heading: 'Who’s busy when',
        body: 'Add the things you’ve got on to the calendar, with their times: work, a dentist, anything. Pick a day and everyone’s busy times sit side by side, with the stretches when you’re all free picked out in green, so a busy morning doesn’t rule out an evening game. Drag along your own line to mark a busy time, drag either end of a bar to change it, and click one to take it off. Times snap to the quarter hour and are written on the bar. Your friends see when you’re busy, never what it is.'
      },
      {
        heading: 'Suggest a better time',
        body: 'Times you’ve been asked about show on your calendar too. If none of them suit, click Suggest another time, drag out one that does, and send it. It shows on everyone’s calendar with your name on it, and they can click it to say yes or no.'
      }
    ]
  },
  {
    version: '0.16.1',
    title: 'A quieter shared collection',
    intro: 'A small one: shared collections get out of your way.',
    sections: [
      {
        heading: 'Icons, not words',
        body: 'Inside a shared collection, the bar beside its name used to spell everything out. Now it’s a row of small icons that stay quiet until you hover them: who it’s shared with, Point, Draw, a lock that lets everyone edit your boxes (or stops them), and a bin to delete it, which still asks before it does. Hover any icon to see what it does.'
      }
    ]
  },
  {
    version: '0.16.0',
    title: 'Collections the whole table shares',
    intro: 'Until now your canvas has been yours alone. This update adds collections the whole party works in together, and lets everyone point and draw on the battle map.',
    sections: [
      {
        heading: 'Shared collections',
        body: 'Right-click the canvas and choose Add, then Shared collection. Anyone at the table can make one, players and DM alike, and its tile turns up on everyone’s canvas. Open it and it’s a collection like any other: the same boxes, the same right-click menu, the same way back out at the top left. Put notes, sticky notes, images, statblocks and Codex entries in it, and everyone sees them appear, move and change as it happens, along with each other’s cursors.'
      },
      {
        heading: 'Yours to change, everyone’s to see',
        body: 'Each box in a shared collection belongs to whoever put it there. You can move, resize, change and close your own; other people’s you can see and bring to the front, but not change. Want help? Let everyone edit mine, beside the breadcrumb, opens all of yours up, and clicking it again takes that back. The DM can change anything. Only tools that make sense together are there: notes, initiative, calendar, quests, reputation, the world map and the Codex.'
      },
      {
        heading: 'Point and draw',
        body: 'Point and Draw sit beside the breadcrumb in a shared collection, and on the battle map’s tool rail for everyone (Q and D). Hold the mouse down to point, and everyone sees your pointer with a short trail and your name. Drawings stay for a few seconds and then fade, so nobody can fill the map with scribbles. The DM can turn pointing and drawing off for players in the map’s settings, which have also been tidied into clear groups.'
      }
    ]
  },
  {
    version: '0.15.0',
    title: 'Props, blockers, and a table that remembers who saw what',
    intro: 'The battle map gets a proper way to dress a scene, and the table keeps better track of who has seen what. Here’s what’s new.',
    sections: [
      {
        heading: 'A prop library for every campaign',
        body: 'The new Props tool (P) opens your campaign’s prop library: barrels, tables, trees, whatever you collect. Sort them into folders, search them, double-click a name to rename it, and drag props onto a folder to move them, or drag a box round several to move or delete them together. Click a prop to put it on the map, then drag it into place and size it from its corner. Props are plain picture files in the campaign’s folder, so they travel with it.',
        image: propsShot,
        caption: 'The prop library, docked at the side of the map, with its folders down the left.'
      },
      {
        heading: 'Blockers, and goodbye to fog',
        body: 'Blockers are invisible walls that stop tokens but let sight and light through: draw one round a table, a statue or the edge of a pit, from the Props tool. Players never see them. Walls and lighting now do everything fog did, so the fog tool is gone, and fog left on older maps is cleared.'
      },
      {
        heading: 'Lights you pick first',
        body: 'Choose a candle, torch, lantern or daylight along the top, then click the map to place it. A light only shows how far it reaches when you pick it, so a room full of torches stays readable. Lights, props and map settings have clearer icons too.',
        image: lightsShot,
        caption: 'Pick the kind of light along the top; a picked light shows its bright and dim rings.'
      },
      {
        heading: 'Scenes players have actually seen',
        body: 'A player only finds a scene in their Sessions box once it has been presented while they were at the table, so someone joining later doesn’t get the whole story up front. Each scene says who has seen it, and you can set it to Always or Never by hand. Text you’ve hidden for just one player can say “Hidden - Only Shown to You”, say it your own way, or not be marked at all.',
        image: scenesShot,
        caption: 'Who can read a scene, and how a player’s private text is marked, at the top of the scene.'
      },
      {
        heading: 'And around the table',
        body: 'Drag a box to select notes and folders in the notes list, and walls or blockers on the map. Show to players always asks who it’s for. Right-click a player to open their sheet, ask for a roll or remove them from the table, and the force roll window has been redesigned. Players see the campaign’s name with a Leave button at the top left, the top bar is regrouped with Friends as an icon, and the dice tray has a Clear history button.'
      }
    ]
  },
  {
    version: '0.14.0',
    title: 'Maps of your world, and who thinks what of the party',
    intro: 'Your world gets a map: pins, the party’s road, fog to reveal as they explore, and planets that circle their suns as the calendar turns. Alongside it, a tracker for who likes the party (and who doesn’t), a stash for everything they carry between them, and a lot of small things that make the table quicker to run.',
    sections: [
      {
        heading: 'A map of your world',
        body: 'Open the World Map box and make a map of anything: the world, a region, a city, a star system. Give it a picture (even a very large one: it’s shrunk to a sensible size as it’s loaded), then add pins for places, notes, quests or people, in any colour. Drag them about, click one to open what it’s for, and right-click the map for more. The party has a flag: walk it with Walk party and it leaves a trail, or drag it to set them down somewhere without one. Turn on fog of war and brush away what they’ve explored; players only ever receive the revealed parts of the picture. Make as many maps as you like and show each to the party when you’re ready. Scroll zooms the map (not the canvas), the middle mouse button drags it with any tool, and Ctrl+Z undoes your last change.',
        image: worldMapShot,
        caption: 'A star system to scale: a planet’s orbit, a measured line and the scale bar (DM, left; a player, right).'
      },
      {
        heading: 'Scale, measuring, and worlds that turn',
        body: 'Tell a map how far it reaches in any unit you like, from feet to leagues to trillions of miles. Or, simpler still, use the Measure tool: drag between two places you know the distance between, type it in, and the map’s scale is set from it. From then on the party’s trail, the Measure tool and a scale bar at the bottom all read in that unit, and you can zoom in until you see the picture’s own pixels. A pin can also go round another pin, once every so many hours, days, weeks or years of your calendar. When you move time on, every orbit moves with it, moons following their planets. Draw them as spheres of any size, type in a planet’s real diameter and its distance from its sun, and lock it to its orbit so dragging it only moves it round.'
      },
      {
        heading: 'Who thinks what of the party',
        body: 'The Reputation box keeps track of how NPCs, factions, guilds, temples and kingdoms feel about the party, from −10 (sworn enemies) to +10 (exalted). You decide every change, and each one goes into a history with a note of why. People can belong to factions, and factions to kingdoms. Keep secret notes, and keep anyone hidden from the players until you show them.',
        image: reputationShot,
        caption: 'Your side, with a secret contact (left), and what the party sees (right).'
      },
      {
        heading: 'A party stash, and quests that pay into it',
        body: 'The Quests box has a Party stash tab: a shared purse and everything the party carries between them. Add loot by name or straight from the Codex, and players take things out (and put them back) themselves, so you can see who has what. Quest rewards can now be Codex items and weapons too, and when a quest is finished its items go into the stash and its coins are shared out. Each player also gets their own private notes on every quest.',
        image: stashShot,
        caption: 'The stash and purse (left), and a quest with a player’s own notes (right).'
      },
      {
        heading: 'Scenes in the order you want',
        body: 'A session’s scenes read left to right and top to bottom, and that no longer slips when one box is bigger than the rest. If you’d rather choose the order yourself, switch a session to Order: set by hand, then click any scene’s number to move it.',
        image: orderShot,
        caption: 'Click a scene’s number to move it.'
      },
      {
        heading: 'And the smaller things',
        body: 'Calendar: a Move time button skips ahead an hour, a day or years, or works out a journey at a travel pace. Ctrl+K now finds quests and their hints, people and factions, and maps and their pins. Deleting something offers Undo for a few seconds, and Ctrl+Z works too. Press ? to see every keyboard shortcut. On the combat map, imported maps keep their exact shape so a map drawn on a grid lines up (set its pixels per square to match), and doors simply open instead of swinging out across the floor.'
      }
    ]
  },
  {
    version: '0.13.0',
    title: 'A browser on the table, and quests with more to them',
    intro: 'The web comes to the canvas: a Browser box with tabs, right beside your notes. Tables in notes are finally pleasant to edit (and some of them roll), notes have a proper right-click menu, and quests can pop up, drop hints, pay in any coin and go to just some of the party.',
    sections: [
      {
        heading: 'A browser on the canvas',
        body: 'The new Browser box sits on the bottom bar for the DM and players alike. It has tabs, an address bar that searches too, and a start page of the pages you keep with the star. Open more Browser boxes from the new-window button or Add ▸ Browser window. Ctrl+scroll zooms a page, and the canvas zooms it with everything else. Each account signs in to sites separately, ads and trackers are blocked, and only the few tabs you looked at last stay loaded, so it stays light.',
        image: browserShot,
        caption: 'Three tabs in a Browser box.'
      },
      {
        heading: 'Tables you edit in place, and tables that roll',
        body: 'A table in a note stays a table now. Click a cell and type: Tab and Shift+Tab move along, Enter goes down a row and adds one at the end. The + strips add a row or a column, and right-clicking a cell inserts, moves, aligns or deletes rows and columns, or drag a row or column by its grip. In a narrow note the table scrolls sideways instead of squashing. A table whose first column is headed d6, d20 and so on, or numbered with ranges like 1-2, gets a die: click it to roll, and the row it lands on lights up.',
        image: tablesShot,
        caption: 'The same note narrow (left) and wide (right), with a d6 road table rolled on a 6.'
      },
      {
        heading: 'A right-click menu for notes',
        body: 'Right-click in a note for Cut, Copy and Paste, Format (bold, italic, headings, lists, checklists, quotes) and Insert: an image, a link to a note, a statblock from the Codex, a table, a roll table, a dice roll, an NPC name or a divider. Ctrl+B and Ctrl+I work too, and pasting cells from a spreadsheet makes a table.',
        image: noteMenuShot
      },
      {
        heading: 'Quests with more to them',
        body: 'Show the party a new quest and it unrolls on their screens. Give a quest notes and hints, each hidden until you reveal it, and players get a little notice when one appears. Rewards can be any mix of coins (copper to platinum, and any your content packs add or rename) as well as XP and items, and each coin is split between the party on its own. A quest can be for chosen players only: just they see it and share its reward. Finished quests fold away under one line.',
        image: questsShot013,
        caption: 'Hints on the DM’s side (left), and a new quest arriving for a player (right).'
      },
      {
        heading: 'Scenes that set themselves up',
        body: 'A scene’s music has an Autoplay switch, on to start with, and its encounters have an Auto-load switch that puts the first fight into Initiative as the scene comes up, once per presentation. Starting a presentation now runs the first scene’s cues too. Handouts can go to chosen players: with more than one player at the table, Show to players asks who.',
        image: cuesShot013,
        caption: 'A scene’s fights set to load and its music set to play.'
      },
      {
        heading: 'And a goblin who reads while you wait',
        body: 'Anything that takes a moment to load (the app starting, a web page, the Codex or the Workshop opening, a party member’s sheet) now shows the goblin at work instead of a blank box. The canvas’s dot grid no longer jitters while a trackpad zooms, and the download buttons on moods are quieter.',
        image: loaderShot
      }
    ]
  },
  {
    version: '0.12.0',
    title: 'Quests, handouts, and a lighter download',
    intro: 'A big one: a quest log that pays out, handouts you can put in front of the whole table, one box to find anything, and a download a quarter of the size, because the music now streams.',
    sections: [
      {
        heading: 'A quest log that pays out',
        body: 'The new Quests box sits on the bottom bar. Write a quest with who gave it, what needs doing and what it pays: gold, XP, and anything else. New quests stay secret until you show them to the party with the eye. Tick one off and its gold and XP are split evenly between the players at the table and added straight to their characters, once only. Players see the quests they know about, with their rewards.',
        image: questsShot,
        caption: 'The DM’s quest log (left), with a secret quest dashed, and what the players see (right).'
      },
      {
        heading: 'Handouts',
        body: 'While you’re hosting, every note and picture on your canvas has a Show to players button. It pops the note or picture up on every player’s screen, with any DM-only parts of a note taken out first.',
        image: handoutShot,
        caption: 'A note sent as a handout, as a player sees it.'
      },
      {
        heading: 'Find anything with Ctrl+K',
        body: 'Press Ctrl+K, or the magnifier in the bottom-left corner, and type. Notes come first, then tools, then creatures from the Codex. Enter opens what you picked on the canvas.',
        image: searchShot
      },
      {
        heading: 'A better presenter, and the encounters in the Initiative box',
        body: 'The presenter at the top is now a card: the scene and its controls, then the scene’s fights and music as chips, with the song that’s playing marked. Scene numbers and arrows follow a scene while you drag it. Your own songs and moods can be cued on scenes. Saved encounters moved into the Initiative box as a tab, which made room for Quests on the bar.',
        image: presenterShot,
        caption: 'A scene with two fights and two songs while it’s being presented.'
      },
      {
        heading: 'Notes that know who mentions them',
        body: 'Under every note is a Mentioned in row listing the other notes that link to it, so you can get back from an NPC to every session they turned up in.',
        image: backlinksShot
      },
      {
        heading: 'A lighter app, and your music everywhere',
        body: 'The built-in music, ambience and Sound Board sounds no longer come in the installer, so it’s about a quarter of the size. Everything still lists as before and streams when played; each mood has a download button, and there’s Download all, to keep them for playing offline. The songs and sounds you add yourself, with your moods and names, now follow your account to any computer you sign in on.',
        image: canvasShot012,
        caption: 'Download all for the music and the Sound Board, and the new Host button beside the campaign’s name.'
      },
      {
        heading: 'And a lot more',
        body: 'Host from the button beside your campaign’s name, and switch campaign or character from a small icon in the corner. Saved layouts now bring back every box where it was, even ones you’d closed, and the built-in layouts only move the tools. Trackpads pan with two fingers and zoom with a pinch, and menus and dialogs work from the keyboard. Players’ names can’t be faked, and sign-ins lock for a while after too many wrong passwords.',
        image: encountersTabShot,
        caption: 'The Initiative box’s new Encounters tab.'
      }
    ]
  },
  {
    version: '0.11.3',
    title: 'Notes on the calendar, and a round of fixes',
    intro: 'A small update: players can read what an event is about on the day it happens, and a batch of things that were getting in the way are fixed.',
    sections: [
      {
        heading: 'Read today’s event notes',
        body: 'When an event on the calendar’s current day is paired with a note, players see a Read note tag on it. Clicking it opens the note to read, even a DM-only one, since pairing it puts it in front of the table. Hidden parts stay hidden, and on other days the note stays closed.'
      },
      {
        heading: 'Presenting and sounds',
        body: 'When you start presenting, players who don’t have the Sessions box out get it opened for them. Looking up a monster or a spell in the Codex now only plays its sound for you, not the whole table; casting a spell from a character sheet still plays for everyone.'
      },
      {
        heading: 'Fixes',
        body: 'Deleted campaigns stay deleted instead of coming back. The DM can write in the party chat again, and a friend’s message notification no longer disappears straight away. A pinned box can’t be dragged off the top of the canvas any more, and any that were stuck there come back into reach.'
      }
    ]
  },
  {
    version: '0.11.2',
    title: 'Secrets in any note',
    intro: 'Hidden text now works everywhere, and you choose who gets to read it. Plus a few fixes to presenting and the turn order.',
    sections: [
      {
        heading: 'Hide part of any note',
        body: 'Select some lines, right-click and choose Hide from other players. Only you and the DM can read them now, in any note, not just session scenes. To let someone in, right-click inside the hidden part and tick them under Who else can see it, or pick them straight away with Hide, but let one player see it. Hidden parts show as a tinted box that says who else sees it, and Unhide puts the text back for everyone. If someone who can’t see a hidden part edits the note, the hidden part is kept.',
        image: hiddenShot,
        caption: 'Two hidden parts: one for nobody else, one Ann can also read, with the right-click menu open.'
      },
      {
        heading: 'Presenting fixed',
        body: 'Pressing Present brings up your presenting controls again, whether or not the Players box is open. Players now see a session only once you present it, and only the scenes you’ve shown them.'
      },
      {
        heading: 'The turn order, your way',
        body: 'Players now see the enemies in their real turn order. If you’d rather keep enemies’ initiative a mystery, turn on Random enemy order for players in the initiative tracker’s settings. Players can also see every combatant’s wounds on their Combat screen, enemies and allies alike.'
      }
    ]
  },
  {
    version: '0.11.1',
    title: 'Busier scenes, and an encounter library',
    intro: 'A smaller update, mostly from your feedback: scenes can hold more, encounters have a home of their own, and a handful of things that weren’t working now are.',
    sections: [
      {
        heading: 'Scenes with several fights and songs',
        body: 'A scene can now have as many encounters and as much music as you like, each added from the top of its note. The first song plays when the scene comes up. While you present, every encounter and song for that scene sits on the bar at the top of the screen: one click loads a fight or plays a song for the table. New scene boxes also open bigger, so there’s room to write under the cues.',
        image: cuesShot,
        caption: 'A scene with two encounters and two songs, and the same cues on the presenter bar above it.'
      },
      {
        heading: 'An encounter library of its own',
        body: 'Saved encounters now live in the Encounter Library, a tool of its own on the canvas and a tab beside Selected in the Combat screen. Search or filter by tag, then open an encounter to load its enemies, save where they stand on the map, make it the encounter for the map that’s up, edit it in the builder or delete it. Saved positions come back whenever a scene loads the encounter.',
        image: encountersShot,
        caption: 'The Encounter Library in Combat: an encounter opened, with its enemies’ positions saved.'
      },
      {
        heading: 'Wounds that match the tracker',
        body: 'With dismemberment on, a big enough hit brings up a wound under that combatant: minor, major or a killing blow, tinted by how bad it is. Pick the body part or roll for it, or skip it. Wounds show as red tags on the combatant, for you and the players.',
        image: woundsShot,
        caption: 'A major wound waiting for a body part, and a goblin already short an ear.'
      },
      {
        heading: 'Fixes',
        body: 'Your own songs and sound effects now play for everyone at the table, and choosing a profile picture works in the installed app. Clicking or selecting text in a note lands where the mouse is at any canvas zoom. The music box’s volume and crossfade sliders stay inside the box, and the battle map’s snap button now says “Snap on” or “Snap off”.'
      }
    ]
  },
  {
    version: '0.11.0',
    title: 'A fresh coat of paint, and a face for everyone',
    intro: 'This update goes back over the menus and tools that had fallen behind the canvas, so the whole app feels like one thing. Here’s what changed.',
    sections: [
      {
        heading: 'Your account, and your face',
        body: 'Your name in the corner is now a round account button, top left beside the mode switch. Click it for light or dark, Settings and signing out. Settings is now a proper window with a page for each thing. On the Profile page, click the circle to choose a profile picture: it shows on your account button, in your friends’ lists, in messages and on the party’s faces at the table.'
      },
      {
        heading: 'Colours that make sense',
        body: 'Choosing colours is down to two picks: an accent for buttons and highlights, and a background tone for everything else. Each swatch shows exactly what you’ll get, the choice applies to light and dark, and contrast stays as readable as the default. Dark mode’s borders, text fields and sliders are easier to tell apart too. (If you picked a background tone before, pick it again to get the improved version.)'
      },
      {
        heading: 'Music and sounds, your own included',
        body: 'The music player and sound board have been rebuilt. Drag your own songs and sound effects in and everyone at the table hears them. Right-click anything to rename it, make your own moods and sound categories, or add sounds to the built-in ones. Minimise the music box and it becomes a small player; each tool now has its own minimised view.'
      },
      {
        heading: 'Redesigned tools',
        body: 'The initiative tracker and encounter builder are cleaner, and adding an enemy is a quick search instead of a huge list. The calendar and its builder are easier to follow, with a simpler time of day and ready-made calendars to start from. The Codex, Friends, Content Packs and Messages all match the rest of the app now.'
      },
      {
        heading: 'And a few fixes',
        body: 'Text on the canvas stays sharp at any zoom. The battle map opens on its centre point and new tokens line up level with it. Making a session no longer drops you into its collection, and :: hidden text is hidden from players again.'
      }
    ]
  },
  {
    version: '0.10.0',
    title: 'A table you lay out yourself',
    intro:
      'The sidebars and tabs are gone. Everything — your notes, the initiative tracker, statblocks, the calendar, music — is now a box on one big canvas you can arrange however your table runs. Here’s the tour. (Prefer the old screens? Settings → Appearance → Classic layout brings them back.)',
    sections: [
      {
        heading: 'Everything is a box on the canvas',
        body: 'Drag boxes by their title bar, resize them from any edge, minimize them to a small tile, or pin one so it stays put while you pan and zoom. Scroll to zoom, and drag with the right or middle mouse button to pan. Your arrangement is saved, and you can save it as a named layout to come back to.',
        image: canvasShot,
        caption: 'A DM’s canvas mid-session: a note, a rollable statblock, sticky notes, the session timer and two collections.'
      },
      {
        heading: 'Right-click to add anything',
        body: 'Right-click empty canvas and pick Add to put something new exactly there: a note, a monster’s statblock, a sticky note, an image, a collection or a session. Below that you can open a player’s sheet, or any tool that isn’t open yet, on the same spot. Players get their own menu with their notes, characters and the party’s sheets.',
        image: menuShot,
        caption: 'The right-click menu — everything opens where you clicked.'
      },
      {
        heading: 'Statblocks you can roll from',
        body: 'Add a monster from the Codex (or the right-click menu) and its statblock becomes a box you can roll from: ability checks, saves, skills, attacks and damage are all buttons. Rolls stay on your side of the screen — the players never see the monster’s numbers.',
        image: statblockShot,
        caption: 'Every bonus and damage roll is a button: the solid part is what gets rolled.'
      },
      {
        heading: 'Sessions, all in one place',
        body: 'Each session is a collection of its own: open it and its scenes are note boxes, numbered and joined by arrows in the order they’ll play. Drag a scene somewhere else and the order follows — left to right, then down. Give a scene an encounter and a music mood from the tiles at the top of its note. Press Present and a small control pins itself to the screen to step through it with the table, bringing each scene into view. Players only ever see the scenes you’ve presented, and their Sessions box simply shows the scene you’re on — nothing pops open on their screen. Close a session’s tile and it’s tucked away, still a click away in the Sessions box.',
        image: sessionsShot,
        caption: 'A session’s collection: its scenes numbered in order, the live one glowing, and the Sessions box listing every session.'
      },
      {
        heading: 'Edit any monster',
        body: 'Every creature in the Codex, and every statblock on the canvas, has an Edit button. Each field is laid out beside the live statblock, and under each action you can see exactly which roll buttons its text will give you. “Write an attack” fills in an attack in the form the statblock rolls. SRD and pack monsters are saved as your own copy in My Creatures.',
        image: editorShot,
        caption: 'The monster editor: the roll buttons each action gets are shown right under it.'
      },
      {
        heading: 'And a little more',
        body: 'Sticky notes for quick reminders that aren’t campaign notes. Collections to tuck a group of boxes into one tile you can open like its own canvas. A session timer in the dock, now with a stopwatch. Images and homebrew Codex entries straight onto the canvas. An encounter builder with monster cards, a difficulty meter and a tagged library, and enemy positions you can save into an encounter so they’re back on the same squares when a scene loads it. Hover cards now sit beside what they explain instead of on top of it, and spells show their details as you hover them in Add Spell. The canvas now looks like parchment, and its edges take on the colour of whatever music is playing.'
      }
    ]
  }
]
