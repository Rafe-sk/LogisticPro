# LogisticPro JMeter smoke plans

Both `LogisticPro.jmx` and `View Results Tree.jmx` are runnable smoke tests. Each uses one client and one iteration to verify API behavior. Start the [isolated backend](../docs/testing.md#start-disposable-services) and run each plan from the project root.

```sh
jmeter -n -t jmeter/LogisticPro.jmx -JapiPort=8000 \
  -l "$LP_TEST_DIR/logisticpro.jtl" -j "$LP_TEST_DIR/logisticpro-jmeter.log"
jmeter -n -t "jmeter/View Results Tree.jmx" -JapiPort=8000 \
  -l "$LP_TEST_DIR/view-results.jtl" -j "$LP_TEST_DIR/view-results-jmeter.log"
```

Use a new result file for each run. A successful smoke run records nine sample rows for `LogisticPro.jmx` and seven for `View Results Tree.jmx`, all with `success=true`. The JMeter process exit status alone does not establish a passing run.

The plans send requests only to `127.0.0.1`, with `apiPort` defaulting to 8000. They require a healthy isolated-test marker before writing fixtures, and stop on sample failure. The six business samples register and sign in with synthetic credentials, update the account profile, open a draft, and save its pickup address and parcel. The main plan also checks the notification inbox and unread count. A Cookie Manager carries the session cookie and an extractor carries the returned draft ID. Checkout, cancellation, tracking and assignment are covered by the focused backend and browser tests.

Use the locally installed JMeter version on these trusted plans. The smoke plans were verified with JMeter 5.6.3.
