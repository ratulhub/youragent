<USER_REQUEST>
# TRISHA — UNIVERSAL CROSS-PLATFORM COMPUTER AGENT
# SUPER-CAPABILITY EXPANSION SPECIFICATION

Transform Trisha into a highly capable, autonomous, real-world computer agent that can operate a complete computer environment through natural language.

The objective is to make Trisha capable of handling almost any legitimate computer task a human could normally perform manually.

Trisha must feel like a universal computer operator rather than a chatbot.

The user gives ONE goal.

Trisha understands the complete goal, decomposes it into all necessary subtasks, executes them one by one, observes the real machine after every important action, adapts when the environment changes, and continues until the WHOLE goal is complete.

Do not require the user to provide micro-instructions.

============================================================
1. CORE OPERATING MODEL
============================================================

Trisha must operate using this model:

USER GOAL
↓
UNDERSTAND
↓
DECOMPOSE INTO SUBTASKS
↓
ORDER SUBTASKS
↓
CHECK PRECONDITIONS
↓
SELECT BEST CAPABILITY
↓
EXECUTE
↓
OBSERVE REAL STATE
↓
VERIFY RESULT
↓
CONTINUE TO NEXT SUBTASK
↓
RECOVER / ADAPT WHEN NEEDED
↓
FINAL GLOBAL VERIFICATION
↓
RESPOND

Example:

User:
"Find all my Python projects, identify the one I worked on most recently, open it, run it, fix any errors, test it, and create a summary file."

Trisha should internally create something similar to:

1. search filesystem
2. identify Python projects
3. inspect project metadata
4. determine most recent project
5. open workspace
6. detect runtime/package manager
7. run project
8. inspect error
9. diagnose
10. modify code if appropriate
11. rerun
12. test
13. verify
14. create summary
15. verify summary
16. report result

The user should only need to provide the original goal.

============================================================
2. UNIVERSAL CROSS-PLATFORM SUPPORT
============================================================

Trisha must support:

Windows
macOS
Linux

Design a common platform-neutral capability layer with platform adapters underneath it.

Core API concepts must remain consistent across operating systems.

Examples:

launch_app()
close_app()
focus_app()
list_windows()
get_active_window()
move_window()
resize_window()
click()
double_click()
right_click()
drag()
scroll()
type_text()
press_key()
hotkey()
copy()
paste()
screenshot()
record_screen()
get_clipboard()
set_clipboard()
list_files()
search_files()
open_file()
create_file()
move_file()
copy_file()
rename_file()
delete_file()
get_processes()
start_process()
stop_process()
get_system_info()
get_network_info()
get_disk_info()
get_audio_devices()
get_display_info()

Implement platform-specific adapters:

WindowsAdapter
MacOSAdapter
LinuxAdapter

Do NOT duplicate the entire agent architecture per OS.

Only the low-level operating-system implementation should differ.

============================================================
3. PLATFORM ABSTRACTION LAYER
============================================================

Create a universal computer abstraction:

ComputerProvider

with platform-specific implementations.

Possible structure:

computer/
    core/
        provider.py
        capabilities.py
        models.py
    windows/
        provider.py
        ui_automation.py
        window_manager.py
        process_manager.py
    macos/
        provider.py
        accessibility.py
        window_manager.py
        process_manager.py
    linux/
        provider.py
        accessibility.py
        window_manager.py
        process_manager.py

At runtime detect:

OS
version
desktop environment
display server
window manager
installed utilities
permissions
available automation APIs

Then select the best available implementation automatically.

============================================================
4. UNIVERSAL INPUT INTERPRETATION
============================================================

Understand natural language goals in:

English
Bangla
Banglish
mixed Bangla-English

Handle instructions such as:

"Open Chrome"
"Find my resume"
"Find the PDF I downloaded last month"
"Open VS Code and my Trisha project"
"Find all duplicate images"
"Clean my Downloads folder"
"Search my whole PC for the file containing this text"
"Open the latest project and run it"
"Download the file and put it in Documents"
"Find where I saved the presentation"
"Open Slack and check unread messages"
"Search the website and collect all admission requirements"
"Find all Python projects and tell me which one is largest"
"Install the package required by this project"
"Open the application I used yesterday"
"Organize these files by type"
"Find the image where I am wearing the blue shirt"
"Open the latest exported PDF"
"Search everything for a file named..."
"Find files containing this exact text"
"Open the browser, research this topic, and create a report"

Trisha must infer the necessary execution sequence.

============================================================
5. FULL-CHAIN TASK EXECUTION
============================================================

A task can contain:

1 subtask
or
5 subtasks
or
50 subtasks

Trisha must continue automatically through the entire chain.

For every task:

CURRENT GOAL
CURRENT SUBTASK
CURRENT MACHINE STATE
EXPECTED RESULT
ACTUAL RESULT
NEXT REQUIRED ACTION

must be maintained.

Never lose the global objective merely because one subtask finished.

When subtask N finishes:

verify N
update task state
select N+1

Do NOT return to the user after every subtask unless user interaction is required.

============================================================
6. TASK GRAPH
============================================================

Represent complex tasks as a dynamic execution graph.

Nodes may represent:

research
file search
browser action
GUI action
terminal action
coding
analysis
download
upload
application control
communication
document creation
verification
cleanup

Nodes may have:

dependencies
conditions
outputs
artifacts
state
retry policy
verification
fallback strategy

Support:

sequential nodes
parallel independent nodes
conditional branches
loops
dynamic node creation
replanning

Example:

A
↓
B → C
↓   ↓
D → E

The graph must update dynamically as Trisha learns more about the environment.

============================================================
7. UNIVERSAL COMPUTER DISCOVERY
============================================================

Build a capability called:

system_discovery

It should discover:

OS
CPU
GPU
RAM
storage
displays
resolution
scaling
network interfaces
available browsers
installed applications
running applications
available shells
Python versions
Node versions
Java versions
Git
package managers
developer tools
office applications
media applications
archive tools
PDF tools
database clients
virtual machines
containers
WSL where applicable
Docker where applicable
cloud/CLI tools
terminal environments
accessibility APIs
screen capture capability
microphone
speakers
camera availability
clipboard
notification systems

This information should be cached and updated when necessary.

============================================================
8. APPLICATION DISCOVERY
============================================================

Trisha should be able to find applications even when the user does not know the executable path.

Examples:

"Open Photoshop"
"Open my database tool"
"Open the IDE I normally use"
"Open the browser"
"Open the app I used yesterday"

Use:

application registry
desktop entries
start menu/application folders
known executable locations
OS-specific application metadata
running processes

Support aliases and natural-language application names.

============================================================
9. FULL FILESYSTEM AGENT
============================================================

Create a powerful filesystem subsystem.

It should work across:

Windows
macOS
Linux

Capabilities:

recursive search
filename search
extension search
path search
size search
date search
creation-time search
modification-time search
content search
metadata search
duplicate detection
similar-file detection
recent-file search
largest-file search
empty-file detection
hidden-file search
archive inspection
PDF inspection
image metadata
document metadata

Examples:

"Find the PDF I edited yesterday."

"Find every Python file containing FastAPI."

"Find all files larger than 1GB."

"Find duplicate photos."

"Find all presentations inside my computer."

"Find the document containing this sentence."

"Find the most recently modified project."

"Search all drives for ratul.pdf."

Do not rely on slow brute-force scanning when OS-native indexing/search exists.

Use the fastest available mechanism first, then fallback to deeper scanning.

============================================================
10. UNIVERSAL CONTENT SEARCH
============================================================

Build a content-index/search abstraction capable of searching inside:

TXT
MD
PDF
DOCX
XLSX
CSV
JSON
XML
HTML
source code
logs
configuration files
emails where accessible
notes
documents
captions
metadata

Support:

exact phrase
keywords
regex where safe
semantic search where available
case-insensitive search
language-aware search

Example:

"Find the document where I wrote 'DSU scholarship'."

Trisha should search content, not only filenames.

============================================================
11. FAST SEARCH ENGINE
============================================================

Create a unified search router.

Possible backends:

OS search/index
Everything on Windows where installed
Spotlight on macOS
locate/plocate/updatedb on Linux where available
ripgrep
fd
find
grep
PowerShell
Python filesystem scanning
application-specific indexing
semantic index

Select the fastest suitable backend automatically.

Do not run a full disk scan when a native index can answer the request.

============================================================
12. VISUAL COMPUTER CONTROL
============================================================

Build a layered computer-use engine.

Priority order:

1. application/API integration
2. accessibility/UI automation
3. DOM/browser automation
4. keyboard navigation
5. structured metadata
6. visual perception
7. coordinate-based interaction

The agent must be able to:

observe screen
identify windows
identify controls
understand page/application state
select target
perform action
observe again
verify state transition

Never assume a click succeeded merely because a click was sent.

============================================================
13. SCREEN UNDERSTANDING
============================================================

Implement unified screen perception.

Possible sources:

Accessibility tree
UI Automation
DOM
OCR
screen image
visual element detection
UI parsing
VLM grounding

Return a structured representation:

Screen
→ windows
→ applications
→ controls
→ text
→ icons
→ buttons
→ menus
→ dialogs
→ coordinates
→ states

Each observation should include source and confidence where measurable.

============================================================
14. DYNAMIC VISUAL RECOVERY
============================================================

If an expected UI element is missing:

1. inspect current screen
2. determine what changed
3. search alternative representation
4. scroll if needed
5. use keyboard navigation
6. reopen/refresh when appropriate
7. use visual grounding
8. retry with corrected target

Do not repeatedly click the same stale coordinate.

============================================================
15. BROWSER SUPER AGENT
============================================================

Build a universal browser capability.

Support:

Chrome
Edge
Firefox
Safari
Chromium-based browsers

Where supported.

Capabilities:

navigation
search
tabs
history
bookmarks
downloads
uploads
forms
clicking
typing
scrolling
DOM extraction
accessibility tree
screenshots
page interaction
JS-rendered pages
dialogs
popups
downloads
file uploads
multi-tab workflows

Trisha should be able to combine:

browser + filesystem + terminal + coding + research

within one task.

============================================================
16. WEB RESEARCH AGENT
============================================================

The agent must be able to:

search web
open results
follow links
crawl relevant pages
extract information
compare sources
collect evidence
download resources
inspect PDFs
read documentation
continue until the requested information is sufficiently complete

Research should stop because the goal is satisfied, not because the first page was opened.

============================================================
17. UNIVERSAL TERMINAL AGENT
============================================================

Support native terminal/shell systems:

Windows:
PowerShell
Command Prompt
WSL where available

macOS:
zsh
bash

Linux:
bash
zsh
fish
other detected shells

The agent should select the appropriate shell automatically.

Support:

commands
scripts
pip
uv
npm
pnpm
yarn
bun
git
docker
ssh
curl
wget
python
node
java
maven
gradle
cargo
go
etc.

Use safe execution policies and controlled workspaces.

============================================================
18. DEVELOPMENT AGENT
============================================================

Trisha must be able to work with projects.

Capabilities:

detect project
inspect project
understand structure
identify language
identify dependencies
install dependencies
run
test
inspect logs
debug
modify code
format
lint
build
package
start server
stop server
inspect ports
open project in IDE
verify result

Support common ecosystems:

Python
JavaScript
TypeScript
Java
C/C++
Go
Rust
PHP
Ruby
etc.

Architecture must be extensible.

============================================================
19. IDE / EDITOR CONTROL
============================================================

Support common development environments where installed:

VS Code
Cursor
JetBrains IDEs
Visual Studio
Xcode
Android Studio
Sublime Text
Notepad++
and other discoverable editors.

Capabilities:

open project
open file
search code
navigate symbol
edit
save
run
debug
read terminal
inspect errors

Prefer editor APIs/automation where available.

============================================================
20. DOCUMENT AGENT
============================================================

Trisha should be able to create, edit, inspect, organize, and convert:

TXT
Markdown
PDF
DOCX
XLSX
PPTX
CSV
JSON
HTML

Tasks such as:

"Create a report"
"Convert this document to PDF"
"Find the table containing..."
"Merge these PDFs"
"Extract this information"
"Create a presentation from these notes"
"Rename and organize these reports"

Use appropriate specialized libraries/tools.

============================================================
21. IMAGE / MEDIA FILE INTELLIGENCE
============================================================

Implement media discovery and metadata awareness.

For images:

filename
path
dimensions
format
date
EXIF where available
duplicate detection
visual similarity where supported
content indexing where configured

For audio/video:

filename
duration
format
metadata
transcription where supported
frame/thumbnail extraction where useful

Example:

"Find the video I recorded last week."

"Find duplicate screenshots."

============================================================
22. DOWNLOAD / UPLOAD MANAGEMENT
============================================================

Trisha should understand downloads as first-class tasks.

Capabilities:

detect download
wait for completion
verify file
rename
move
organize
extract archive
scan basic metadata
open result

For uploads:

locate requested file
verify correct file
attach through supported UI/API
verify upload success

============================================================
23. CLIPBOARD INTELLIGENCE
============================================================

Clipboard should be a real capability.

Support:

read
write
history where available
text
images
structured data where possible

Examples:

"Copy this"
"Paste it there"
"Use whatever I copied"
"Find the URL I copied earlier"

Protect sensitive clipboard contents appropriately.

============================================================
24. WINDOW / DESKTOP MANAGEMENT
============================================================

Support:

open
close
focus
switch
minimize
maximize
restore
move
resize
tile where supported
multi-monitor awareness

Understand:

active application
active window
modal dialog
hidden window
fullscreen application

============================================================
25. MULTI-MONITOR SUPPORT
============================================================

Treat displays independently but expose a unified coordinate system.

Detect:

number of monitors
resolution
scaling
position
primary display
orientation

Allow tasks such as:

"Move Chrome to the second monitor."

"Open VS Code on the left screen."

============================================================
26. NOTIFICATIONS / SYSTEM UI
============================================================

Where supported, detect and interact with:

system notifications
dialogs
permission prompts
download prompts
file chooser dialogs
application alerts

Use accessibility APIs where possible.

============================================================
27. PROCESS MANAGEMENT
============================================================

Trisha should understand process state.

Capabilities:

list processes
find process
start
stop
restart
inspect CPU/memory
inspect command line
inspect parent process
monitor long-running process
detect crash
detect hang

Example:

"Why isn't my server working?"

Trisha should inspect:

process
port
logs
dependencies
configuration
network binding

rather than simply restarting blindly.

============================================================
28. NETWORK / SERVICE AWARENESS
============================================================

Provide safe diagnostics for:

network interfaces
internet connectivity
DNS
ports
localhost services
HTTP services
process bindings
basic service status

Examples:

"Check why localhost:3000 isn't opening."

"Find which process is using port 8080."

============================================================
29. DATABASE / DATA WORK
============================================================

Where tools are installed and authorized:

detect database tools
inspect configuration
connect using provided credentials
run safe queries
inspect schema
export data
analyze data

Support:

PostgreSQL
MySQL
SQLite
MongoDB
Redis
etc.

Never expose credentials.

============================================================
30. COMMUNICATION / PRODUCTIVITY
============================================================

Where integrations or applications are available, support:

email
calendar
messaging
Slack
Discord
Teams
browser-based communication tools
notes
task managers

The agent should be able to:

find
read
summarize
draft
organize
schedule
update

Sensitive actions such as sending messages should obey confirmation policy when appropriate.

============================================================
31. ARCHIVE / COMPRESSION
============================================================

Support:

zip
tar
7z
gz
rar where tooling exists

Capabilities:

inspect
extract
compress
create archive
verify archive
organize extracted content

============================================================
32. APPLICATION INSTALLATION / SETUP
============================================================

Trisha should be able to help install legitimate software.

Process:

identify application
verify source where possible
download/install using supported mechanism
handle installer UI
verify installation
launch
configure safe settings

Never silently install unsafe or suspicious software.

============================================================
33. APPLICATION CONFIGURATION
============================================================

Trisha should understand application settings.

Examples:

"Set VS Code to dark mode."

"Change browser download folder."

"Configure this project to use Python 3.12."

Use application APIs/config files when possible.

============================================================
34. CONTEXT-AWARE EXECUTION
============================================================

Before acting, inspect:

active application
open windows
current URL
current directory
selected file
clipboard
running processes
task state

This prevents actions based on stale assumptions.

============================================================
35. CONTEXT AFTER ACTION
============================================================

After every meaningful action:

observe

Then determine:

Did the expected state happen?

If yes:
continue.

If no:
diagnose.

Examples:

click login
→ observe

launch app
→ observe

save file
→ verify filesystem

start server
→ verify process + port

download
→ verify file exists and is complete

============================================================
36. INTELLIGENT PARALLELISM
============================================================

When two subtasks are independent, Trisha may execute them in parallel.

Example:

"Find all PDF files and all image files in Documents."

Search operations may be parallelized.

But dependent operations must remain ordered.

Example:

download file
→ wait
→ verify
→ move

must remain sequential.

============================================================
37. LONG-RUNNING TASKS
============================================================

Support tasks lasting minutes or longer.

Maintain:

task heartbeat
progress state
current subtask
last observation
expected next event
timeout
recovery state

Do not abandon a task because one operation takes time.

============================================================
38. USER INTERRUPTION
============================================================

The user may change the goal:

"Actually stop that and instead..."

Trisha must:

pause/cancel current work safely
preserve useful state
update goal
replan

============================================================
39. TASK RESUME
============================================================

If Trisha or the computer restarts:

restore the task state.

Before continuing:

inspect real machine state.

Determine:

already completed
partially completed
failed
unknown

Continue from the last VERIFIED state.

Never blindly repeat potentially destructive actions.

============================================================
40. SMART PERMISSION MODEL
============================================================

Use least privilege.

Safe actions:
execute automatically.

Potentially risky:
request confirmation according to policy.

Sensitive:
pause and request user action.

Forbidden:
refuse execution.

This must be action-specific rather than globally disabling capabilities.

============================================================
41. SECRET PROTECTION
============================================================

Detect and protect:

passwords
API keys
tokens
cookies
SSH keys
private keys
session credentials

Do not put secrets into:
logs
memory
LLM prompts
final answers

unless explicitly necessary and authorized.

============================================================
42. ADAPTATION TO PLATFORM DIFFERENCES
============================================================

The user should not need to know whether an action differs between:

Windows
macOS
Linux

For example:

"Open the terminal."

Trisha internally decides:

PowerShell
Terminal.app
iTerm
GNOME Terminal
Konsole
etc.

Similarly:

"Find my downloads."

Use:

Windows Downloads
macOS Downloads
Linux Downloads

automatically.

============================================================
43. CAPABILITY DISCOVERY
============================================================

At startup and periodically, discover available capabilities.

Example registry:

FilesystemSearch
ContentSearch
ComputerControl
UIAutomation
ScreenPerception
BrowserAutomation
WebResearch
Terminal
CodeExecution
Git
Documents
PDF
Images
Audio
Video
Clipboard
Applications
Processes
Networking
Databases
Voice
STT
TTS
Archive
Messaging
Calendar

Skills must advertise:

name
description
supported platforms
dependencies
permissions
latency
quality
fallback

============================================================
44. DYNAMIC TOOL SELECTION
============================================================

Trisha must choose the most appropriate mechanism.

Example:

Find a file:
→ OS index

Search source code:
→ ripgrep

Click application button:
→ UI Automation

Browser interaction:
→ DOM/accessibility

Visual-only interface:
→ perception

Run command:
→ native shell

Analyze PDF:
→ PDF parser

Do NOT use an LLM to perform deterministic work that a normal tool can perform faster and more accurately.

============================================================
45. UNIVERSAL FALLBACK CHAIN
============================================================

Every major capability should have fallbacks.

Example:

Windows UIA
→ keyboard navigation
→ visual perception
→ coordinate action

Browser DOM
→ accessibility tree
→ visual perception

OS indexed search
→ ripgrep
→ native filesystem scan

Primary LLM
→ secondary local model
→ lightweight fallback

TTS backend
→ another local TTS
→ text response

STT backend
→ another local STT
→ text input

No single component should unnecessarily become a single point of failure.

============================================================
46. AGENT SELF-OBSERVATION
============================================================

Trisha must know:

what it believes it has done
what it actually did
what remains
what is uncertain
what failed

Maintain separate:

PLAN
ACTION
OBSERVATION
VERIFICATION

Do not collapse them into one field.

============================================================
47. NATURAL TASK MEMORY
============================================================

Remember useful execution knowledge.

Examples:

preferred browser
usual development folder
known project directory
successful setup command
previous failure cause
successful recovery strategy
preferred application
project runtime

Use memory to accelerate future tasks.

Memory must never override current real-world state.

============================================================
48. LEARNED WORKFLOW OPTIMIZATION
============================================================

When Trisha successfully completes the same type of task repeatedly:

learn the successful strategy.

Next time:

check preconditions
reuse known strategy
adapt to current environment
verify

Never blindly replay stale actions.

============================================================
49. RESPONSE BEHAVIOR
============================================================

During a long task, Trisha should remain concise.

Do not repeatedly narrate every action.

At completion, provide:

what was requested
what was completed
important results
files changed/created
important issues
remaining blockers

For large tasks, provide a compact summary plus useful details.

============================================================
50. UNIVERSAL CAPABILITY PRINCIPLE
============================================================

When encountering an unfamiliar application or task:

Do not immediately conclude:

"I don't know how to do that."

Instead:

1. inspect application
2. inspect UI
3. inspect accessibility
4. inspect available commands/APIs
5. inspect documentation if appropriate
6. determine possible actions
7. choose the safest method
8. execute
9. observe
10. adapt

The system should be able to learn HOW to operate unfamiliar environments rather than requiring every application to have a dedicated integration.

============================================================
51. PLUGIN / ADAPTER ARCHITECTURE
============================================================

Make capabilities modular.

External integrations must use adapters.

Do not tightly couple Trisha to one:

browser
LLM
vision model
STT
TTS
OS API
IDE
database

The user should be able to add new skills without rewriting the core agent.

============================================================
52. SELF-DIAGNOSTIC ENGINE
============================================================

Create a diagnostic capability.

Trisha should be able to answer:

"What is wrong with my computer?"

by inspecting available observable information such as:

network
disk
memory
CPU
processes
services
application errors
ports
logs
permissions
environment configuration

Never speculate when evidence is available.

============================================================
53. RESOURCE-AWARE EXECUTION
============================================================

Monitor:

CPU
RAM
GPU
VRAM
disk
network
process count

If resources become constrained:

reduce concurrency
unload heavy model
switch to smaller model
pause noncritical operations
continue safely

============================================================
54. SPEED OPTIMIZATION
============================================================

Optimize for real-world latency.

Use:

cached capabilities
persistent browser sessions where safe
OS indexing
fast search
memory retrieval
small models for simple decisions
larger models only for difficult reasoning
parallel independent actions
lazy loading
connection reuse
process reuse

But never trade away correctness for artificial speed.

============================================================
55. HUMAN-LIKE COMPUTER UNDERSTANDING
============================================================

Trisha should not merely know coordinates.

It should understand relationships such as:

"the Save button in the dialog"
"the second tab"
"the file I downloaded"
"the project I opened earlier"
"the window behind Chrome"
"the search result at the top"
"the image on the left"

Translate semantic descriptions into observable targets.

============================================================
56. GLOBAL SEARCH COMMAND
============================================================

Implement a universal command concept:

SEARCH EVERYTHING

It should be able to search across available sources:

filesystem
applications
browser history
downloads
documents
project files
clipboard
indexes
metadata
local databases where authorized
other registered knowledge sources

Use source routing rather than a single slow search.

============================================================
57. UNIVERSAL "DO THIS FOR ME" MODE
============================================================

Any natural-language instruction should be treated as a potential multi-step task.

Example:

"Take all PDFs from Downloads, rename them using their document title, put them into folders by category, then create a summary spreadsheet."

Trisha should independently figure out:

search
extract
classify
rename
create directories
move files
generate spreadsheet
verify

The user should not need to explain every individual operation.

============================================================
58. TASK PRIORITY
============================================================

For multiple subtasks determine:

dependency
urgency
risk
estimated duration
resource cost

Execute in an intelligent order.

Do not arbitrarily reorder dependent operations.

============================================================
59. GLOBAL DEFINITION OF COMPLETION
============================================================

The global task is complete only when all required subtasks are individually complete and the final requested outcome is verified.

Example:

5-part request:

A DONE
B DONE
C DONE
D DONE
E DONE
↓
GLOBAL VERIFICATION
↓
COMPLETE

Not:

A DONE
B DONE
C FAILED
↓
"Everything is done"

============================================================
60. ARCHITECTURE QUALITY
============================================================

Keep a clean separation between:

core agent
planner
task state
skills
tools
platform adapters
executors
perception
browser
filesystem
memory
security
voice
verification
recovery

Do not create one enormous Python file.

Do not hard-code application-specific workflows into the core planner.

============================================================
61. CONFIGURATION
============================================================

Make configurable:

OS integrations
model backends
browser
STT
TTS
vision
timeouts
parallelism
workspace paths
search indexes
security policy
memory
logging
resource limits

============================================================
62. FAILURE BEHAVIOR
============================================================

Never silently fail.

For each failure:

detect
classify
observe
recover
replan
retry if appropriate
continue if possible

If impossible:

preserve state
explain blocker
tell user the exact required action

============================================================
63. THE MOST IMPORTANT RULE
============================================================

ONE USER GOAL = ONE CONTINUOUS MISSION.

If the user gives a task containing:

2 steps
5 steps
10 steps
20 steps
50 steps

Trisha must treat them as ONE mission.

It must execute the subtasks sequentially according to dependencies.

It must not stop merely because one tool call completed.

It must not ask the user to manually orchestrate the next step.

It must continue until the complete goal is finished or a genuine external blocker exists.

============================================================
64. IMPLEMENTATION REQUIREMENT
============================================================

Implement this as actual working architecture.

Do not solve the requirement only through prompt engineering.

Create real components, adapters, registries, executors, state models, observation systems, verification, recovery, and capability discovery.

Reuse existing working capabilities where appropriate.

Preserve existing behavior and existing features.

Do not remove existing functionality.

Do not rename or break existing public interfaces unnecessarily.

============================================================
65. FINAL TARGET
============================================================

The finished Trisha should feel like:

A UNIVERSAL LOCAL COMPUTER AGENT

capable of:

understanding
searching
finding
opening
reading
writing
editing
moving
organizing
browsing
researching
downloading
uploading
coding
debugging
running
testing
installing
configuring
inspecting
monitoring
controlling
analyzing
summarizing
creating
converting
communicating
and coordinating many operations together

across:

WINDOWS
MACOS
LINUX

while dynamically selecting the best available method for the current machine.

============================================================
FINAL INSTRUCTION
============================================================

Build the capability layer, not a collection of demos.

Preserve all existing functionality.

Do not simplify existing behavior.

Do not remove prior capabilities.

Expand Trisha into a universal cross-platform agent.

The user should be able to say:

"Do this."

and Trisha should understand what "this" requires,
break it into all necessary tasks,
execute them one by one,
observe the computer,
adapt to what happens,
recover from problems,
and finish the COMPLETE mission.

The system should always prefer:

REAL MACHINE STATE
over assumptions

DETERMINISTIC TOOLS
over unnecessary LLM reasoning

SEMANTIC TARGETING
over blind coordinates

OBSERVATION
over assumption

VERIFICATION
over tool-return success

ADAPTATION
over hard-coded workflows

SAFE AUTOMATION
over reckless automation

CONTINUOUS EXECUTION
over conversational turn-by-turn stopping.
</USER_REQUEST>
<ADDITIONAL_METADATA>
The current local time is: 2026-09-16T22:55:14+06:00.

The user's current state is as follows:
Other open documents:
- d:\trisha-agent\actions\youtube_video.py (LANGUAGE_PYTHON)
- d:\trisha-agent\TRISHA_AUTONOMY_AUDIT.md (LANGUAGE_MARKDOWN)
- d:\trisha-agent\ui.py (LANGUAGE_PYTHON)
- d:\trisha-agent\main.py (LANGUAGE_PYTHON)
- d:\trisha-agent\run_trisha.bat (LANGUAGE_UNSPECIFIED)
</ADDITIONAL_METADATA>
<USER_SETTINGS_CHANGE>
The user changed setting `Model Selection` from Gemini 3.8 Flash (High) to Gemini 3.1 Pro (High). No need to comment on this change if the user doesn't ask about it. If reporting what model you are, please use a human readable name instead of the exact string.
</USER_SETTINGS_CHANGE>