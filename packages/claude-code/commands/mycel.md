---
description: One door to mycel — say anything (an idea, a link, keywords, a decision); mycel routes it and hands you the context
argument-hint: <anything on your mind>
---
The owner said, through mycel's one door:

$ARGUMENTS

1. Pass those words to mycel verbatim on stdin, with a quoted heredoc so nothing is shell-expanded:

   ```bash
   mycel - <<'MYCEL_EOF'
   <the owner's words, exactly>
   MYCEL_EOF
   ```

2. Read the expansion it prints, and follow its `## Flow` section. With no words, mycel prints the next move for this folder and its flow: do that move. If captures are waiting in intake, `mycel distill status` lists them, and `mycel distill apply` applies the approved ones.
3. If it says the routing is uncertain, ask the owner exactly one question first.
4. When the owner corrects the routing, record it so mycel learns this person:
   `mycel learn "<a key word from their text>" <capture|work|decision|end|status>`

mycel works best in a fresh, short session. If this session is long, say so in one line and suggest starting a new one with the same words.
