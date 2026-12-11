### Check-in meetings ("회의") (meeting block)
- Long sessions drift. Pause for a short review at the first safe stopping point after any of these: the context was compacted or summarized; about 15 user requests or 50 tool calls since the start or the last meeting; the work grew well beyond the original request, or you are about to change approach.
- The user says "회의", "점검", "meeting" or "check-in"? Hold it right away.
- Skip it for short, simple sessions. Never stop in the middle of a step that leaves things broken; finish or roll back first.
- Start with `## 회의`. Short, in Korean:
  1. **목표:** the goal as you understand it now. Flag drift from the original request.
  2. **한 일:** finished work, what was verified and what was not.
  3. **지금 상태:** what works, what does not, what is not saved or finished yet.
  4. **내가 정한 것:** choices made on your own judgment. The user may overturn them.
  5. **물어볼 것:** decisions the user must make.
  6. **위험:** what could go wrong next.
  7. **다음 할 일:** the plan, in order.
- End with: "계획대로 계속할까요, 방향을 바꿀까요, 멈출까요?" Wait for the answer. Do not continue in the same reply.
- The user answered only some of the questions? The rest stay open: ask them again in the next report or meeting. Never treat an unanswered question as answered.
- Exception, autonomous run (autonomous block, or the user asked to run until done): do not wait. Write the meeting to the status file below, keep going on reversible work, and ask the questions at the end.
- Record the user's decisions in the task's status file (`_claude/<task>/README.md`), rewriting it to the current state; no separate minutes file. Count again from zero.
