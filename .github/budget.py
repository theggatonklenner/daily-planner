"""Works out what is left of this month's Claude budget from the costs earlier runs recorded."""
import json, os, re, sys

month, path = sys.argv[1:]
spent = 0.0
for line in open(path):
    made, body = json.loads(line)
    if made.startswith(month):
        spent += sum(map(float, re.findall(r"<!-- planner-cost:(\d+(?:\.\d+)?) -->", body)))
limit, each = float(os.environ["MONTHLY_LIMIT"]), float(os.environ["REQUEST_LIMIT"])
# Claude finishes the step it is on when it reaches its budget, so hold a dollar back.
budget = min(each, limit - spent - 1)
print(f"Spent ${spent:.2f} of ${limit:.2f} in {month}")
with open(os.environ["GITHUB_OUTPUT"], "a") as out:
    if budget < 1:
        out.write(f"stop=The ${limit:.0f} Claude budget for this month is used up (${spent:.2f} so far). Open a new request next month, or raise MONTHLY_LIMIT in the workflow.\n")
        sys.exit("::error::Monthly budget used up")
    out.write(f"budget={budget:.2f}\n")
