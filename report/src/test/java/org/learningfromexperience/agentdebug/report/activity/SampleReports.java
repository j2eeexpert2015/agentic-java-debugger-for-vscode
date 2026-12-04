package org.learningfromexperience.agentdebug.report.activity;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;

import org.learningfromexperience.agentdebug.report.format.ReportFormat;

/**
 * Sample HTML reports from invented runs (Ayan, 29 Nov 01:51): what a rich investigation could look like, to plan the
 * test programs and bugs that make real agent runs travel like this (docs/design/sample-report-scenarios.md). The runs
 * are made up; every report says SAMPLE in its header. Not a test: run {@code main} from the IDE (report module, test
 * classpath); argument: the output folder (default {@code target/sample-reports}).
 *
 * @author Ayan Dutta
 */
public class SampleReports {

    static Path out = Path.of("target/sample-reports");

    static final String PRODUCT = "Agentic Debugger for Eclipse · SAMPLE (invented run, for planning)";

    /** Builds the steps of one invented run, with realistic times. */
    static final class Run {
        final List<ActivityStore.Step> steps = new ArrayList<>();
        final Instant t0;
        double t = 0;
        final String launch;
        final String thread;

        Run(String start, String launch, String thread) {
            this.t0 = Instant.parse(start);
            this.launch = launch;
            this.thread = thread;
        }

        String at(double s) {
            return t0.plusMillis((long) (s * 1000)).toString();
        }

        Run add(String kind, String status, String title, List<String> reader, double dur, double think, String... tech) {
            List<String> d = new ArrayList<>(reader);
            d.add(ReportFormat.TECHNICAL_DETAILS);
            d.addAll(List.of(tech));
            steps.add(new ActivityStore.Step(kind, title, status, d, (long) (dur * 1000), at(t), at(t + dur)));
            t += dur + think;
            return this;
        }

        Run bp(String type, int line, String purpose, double think) {
            return add("BREAKPOINT", "OK", "Set breakpoint: " + simple(type) + ", line " + line,
                    List.of("New breakpoint owned by the agent; it is removed again at cleanup."), 0.1, think,
                    "Tool: set_breakpoint", "typeName: " + type, "lineNumber: " + line, "purpose: " + purpose,
                    "Result: created=true, owner=agent");
        }

        Run cbp(String type, int line, String cond, String purpose, double think) {
            return add("BREAKPOINT", "OK", "Set conditional breakpoint: " + simple(type) + ", line " + line + " (when " + cond + ")",
                    List.of("New breakpoint owned by the agent; it pauses only when " + cond + "."), 0.1, think,
                    "Tool: set_conditional_breakpoint", "typeName: " + type, "lineNumber: " + line,
                    "condition: " + cond, "purpose: " + purpose, "Result: created=true, owner=agent");
        }

        Run removeBp(String type, int line, double think) {
            return add("BREAKPOINT", "OK", "Removed breakpoint: " + simple(type) + ", line " + line, List.of(), 0.05, think,
                    "Tool: remove_breakpoint", "typeName: " + type, "lineNumber: " + line, "Result: removed=true");
        }

        Run app(String main, double dur, double think) {
            return add("LAUNCH", "OK", "Started application in debug mode: " + main,
                    List.of("Started a new JVM in debug mode with the existing launch configuration."), dur, think,
                    "Tool: start_java_application", "mainType: " + main, "Result: launchName=" + main);
        }

        Run test(String cls, String method, double dur, double think) {
            return add("LAUNCH", "OK", "Started JUnit test in debug mode: " + cls + "." + method,
                    List.of("Started the test in a new JVM in debug mode."), dur, think,
                    "Tool: start_junit_test", "typeName: " + cls, "methodName: " + method, "Result: launchName=" + cls);
        }

        Run request(String method, String path, String scenario, String body, double think) {
            return add("HTTP", "OK", "Sent HTTP request: " + method + " " + path + " (" + scenario + " scenario)",
                    List.of(method + " http://127.0.0.1:8080" + path, "Body sent: " + body, "Request id: r" + steps.size() + " (PENDING)"),
                    0.2, think, "Tool: start_fixture_http_request", "scenario: " + scenario);
        }

        Run response(int status, String body, double think) {
            return add("HTTP", "OK", "Received HTTP response: " + status, List.of("HTTP " + status, "Body: " + body), 0.1,
                    think, "Tool: get_fixture_http_request");
        }

        /** vars: name, type, value triples. */
        Run pause(String how, String cls, String method, int line, String frames, double wait, double think, String... vars) {
            List<String> r = new ArrayList<>(List.of("Thread: " + thread, "Frames: " + frames, "",
                    "Variable           Type            Value", "---------------    ------------    -----"));
            for (int i = 0; i < vars.length; i += 3) r.add(String.format("%-15s    %-12s    %s", vars[i], vars[i + 1], vars[i + 2]));
            return add("STOP", "OK", how + ": " + cls + "." + method + ", line " + line, r, wait, think,
                    "Tool: wait_for_stop", "launchName: " + launch, "timeoutSeconds: 30");
        }

        Run ended(double wait, double think) {
            return add("STOP", "OK", "Program ended without pausing", List.of("No stop: TERMINATED"), wait, think,
                    "Tool: wait_for_stop", "launchName: " + launch);
        }

        Run control(String action, String title, String purpose, double think) {
            return add("STEP", "OK", title, List.of(), 0.05, think, "Tool: control_debug_session", "launchName: " + launch,
                    "action: " + action, "purpose: " + purpose, "Result: accepted=true");
        }

        Run resume(String purpose, double think) { return control("RESUME", "Resumed execution", purpose, think); }
        Run over(String purpose, double think) { return control("STEP_OVER", "Stepped over the current line", purpose, think); }
        Run into(String purpose, double think) { return control("STEP_INTO", "Stepped into the method call", purpose, think); }
        Run out(String purpose, double think) { return control("STEP_RETURN", "Stepped out of the method", purpose, think); }

        Run eval(String expr, String result, String purpose, double think) {
            return add("INSPECT", "OK", "Evaluated expression: " + expr, List.of(result), 0.3, think,
                    "Tool: evaluate_expression", "expression: " + expr, "purpose: " + purpose, "Result: value=" + result);
        }

        Run expand(String path, double think, String... vars) {
            List<String> r = new ArrayList<>(List.of("Variable           Type            Value",
                    "---------------    ------------    -----"));
            for (int i = 0; i < vars.length; i += 3) r.add(String.format("%-15s    %-12s    %s", vars[i], vars[i + 1], vars[i + 2]));
            return add("INSPECT", "OK", "Expanded variable: " + path, r, 0.2, think, "Tool: expand_frame_variable", "path: " + path);
        }

        Run junit(String title, List<String> lines, double think) {
            return add("OTHER", "OK", title, lines, 0.3, think, "Tool: get_junit_results");
        }

        Run cleanup(String... lines) {
            List<String> r = new ArrayList<>(List.of("Action: CLEANUP"));
            r.addAll(List.of(lines));
            return add("CLEANUP", "OK", "Finished investigation and cleaned up", r, 0.2, 0);
        }

        ActivityStore.Investigation inv(String id, String request, String conclusion, String analysis) {
            return new ActivityStore.Investigation(id, "NORMAL", "claude-code 2.1.332", request, true, at(-1), steps, 0,
                    "FINISHED", conclusion, List.of(), null, at(t), ActivityStore.PROGRAM_ENDED, null, at(t), analysis,
                    "eclipse-debugger 0.1.8", "claude-sonnet-5-5", "medium");
        }
    }

    static String simple(String t) {
        return t.substring(t.lastIndexOf('.') + 1);
    }

    static String q(String s) {
        return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }

    static String lines(String... l) {
        StringBuilder b = new StringBuilder("[");
        for (int i = 0; i < l.length; i++) b.append(i == 0 ? "" : ",").append(q(l[i]));
        return b.append("]").toString();
    }

    static void write(String file, ActivityStore.Investigation inv) throws Exception {
        String html = ActivityPage.report(inv, 0, ZoneId.of("Asia/Kolkata"), PRODUCT);
        Files.writeString(out.resolve(file), html);
    }

    public static void main(String[] a) throws Exception {
        if (a.length > 0) out = Path.of(a[0]);
        Files.createDirectories(out);
        tier();
        mutableKey();
        recursion();
        shippingTwice();
        cachedPrice();
        renewal();
        topSellers();
    }

    // ---- core Java 1: loyalty tier one too low (boundary, call into a policy class and back) ----------------------
    static void tier() throws Exception {
        Run r = new Run("2026-11-29T04:00:00Z", "LoyaltyApplication", "main (index 0)");
        r.bp("org.lfe.loyalty.OrderProcessor", 18, "See the points the customer has before the tier is chosen.", 3.2)
                .app("LoyaltyApplication", 1.6, 0.4)
                .pause("Paused at breakpoint", "OrderProcessor", "process", 18,
                        "OrderProcessor.process:18  <  LoyaltyApplication.main:12", 1.4, 6.1,
                        "customer", "Customer", "Customer[id=C-1042, name=Mira]", "orderTotal", "BigDecimal", "250.00",
                        "points", "int", "1000")
                .eval("customer.lifetimePoints()", "1000", "Points before this order: exactly the Gold threshold.", 4.0)
                .into("Follow points into the tier decision.", 0.2)
                .pause("Paused after step", "PointsCalculator", "pointsFor", 9,
                        "PointsCalculator.pointsFor:9  <  OrderProcessor.process:19  <  LoyaltyApplication.main:12", 0.1, 5.4,
                        "total", "BigDecimal", "250.00", "rate", "int", "4", "points", "int", "1000")
                .over("Let the earned points be added.", 0.2)
                .pause("Paused after step", "PointsCalculator", "pointsFor", 10,
                        "PointsCalculator.pointsFor:10  <  OrderProcessor.process:19  <  LoyaltyApplication.main:12", 0.1, 3.8,
                        "total", "BigDecimal", "250.00", "rate", "int", "4", "points", "int", "1000", "earned", "int", "0")
                .into("Enter the tier rule with the final points.", 0.2)
                .pause("Paused after step", "TierPolicy", "tierFor", 14,
                        "TierPolicy.tierFor:14  <  PointsCalculator.pointsFor:11  <  OrderProcessor.process:19  <  LoyaltyApplication.main:12",
                        0.1, 7.9, "points", "int", "1000", "GOLD_MIN", "int", "1000")
                .eval("points > GOLD_MIN", "false", "The rule compares with > : 1000 is not above 1000.", 3.1)
                .eval("points >= GOLD_MIN", "true", "With >= the boundary is included, as the spec says.", 4.6)
                .out("Return to the caller with the tier.", 0.2)
                .pause("Paused after step", "OrderProcessor", "process", 20,
                        "OrderProcessor.process:20  <  LoyaltyApplication.main:12", 0.1, 4.2,
                        "customer", "Customer", "Customer[id=C-1042, name=Mira]", "orderTotal", "BigDecimal", "250.00",
                        "points", "int", "1000", "tier", "Tier", "SILVER")
                .resume("Let the program finish and print the receipt.", 0.2)
                .ended(0.8, 2.0)
                .cleanup("Removed own breakpoint OrderProcessor:18", "JVM ended: true");
        String analysis = "{\"title\":\"Gold customers at exactly 1000 points get Silver\","
                + "\"trackedValue\":{\"name\":\"tier\",\"expected\":\"GOLD\",\"actual\":\"SILVER\"},"
                + "\"findings\":[{\"at\":\"OrderProcessor.process:18\",\"text\":\"The customer starts with 1000 points, the Gold threshold.\"},"
                + "{\"at\":\"PointsCalculator.pointsFor:10\",\"text\":\"No points earned on this order yet (earned is added after the tier).\"},"
                + "{\"at\":\"TierPolicy.tierFor:14\",\"text\":\"points > GOLD_MIN is false for 1000; points >= GOLD_MIN is true.\"},"
                + "{\"at\":\"OrderProcessor.process:20\",\"text\":\"tier = SILVER comes back to the caller.\"}],"
                + "\"rootCause\":{\"file\":\"TierPolicy.java\",\"lines\":\"14\",\"explanation\":\"The boundary uses > instead of >=, so exactly 1000 points is not Gold.\"},"
                + "\"source\":{\"path\":\"src/main/java/org/lfe/loyalty/TierPolicy.java\",\"from\":11,\"highlightFrom\":14,\"highlightTo\":14,"
                + "\"lines\":" + lines("    static final int GOLD_MIN = 1000;", "", "    Tier tierFor(int points) {",
                "        if (points > GOLD_MIN) return Tier.GOLD;", "        if (points > SILVER_MIN) return Tier.SILVER;",
                "        return Tier.BRONZE;", "    }") + "},"
                + "\"fix\":\"Use points >= GOLD_MIN (and >= SILVER_MIN) in TierPolicy.tierFor.\"}";
        write("core-java-1-loyalty-tier-boundary.html", r.inv("smp-tier",
                "Mira has exactly 1000 loyalty points but her receipt says SILVER; the rules say 1000 points is GOLD. Debug"
                        + " LoyaltyApplication in loyalty-demo with the eclipse-debugger tools and find where the tier goes wrong.",
                "## Root cause\n`TierPolicy.java:14` compares `points > GOLD_MIN`; at exactly 1000 that is false, so the"
                        + " customer falls through to SILVER.\n## Fix\nUse `>=` for the tier thresholds.", analysis));
    }

    // ---- core Java 2: mutable HashMap key (stock disappears after a rename) ----------------------------------------
    static void mutableKey() throws Exception {
        Run r = new Run("2026-11-29T04:10:00Z", "WarehouseApplication", "main (index 0)");
        r.bp("org.lfe.stock.Inventory", 21, "See the key and the bucket when stock is added.", 2.6)
                .bp("org.lfe.stock.Inventory", 33, "See the lookup that returns 0.", 2.1)
                .app("WarehouseApplication", 1.8, 0.3)
                .pause("Paused at breakpoint", "Inventory", "add", 21,
                        "Inventory.add:21  <  Warehouse.receive:15  <  WarehouseApplication.main:9", 1.2, 5.0,
                        "sku", "Sku", "Sku[code=TEA-01]", "qty", "int", "40", "stock", "HashMap", "size=0")
                .eval("sku.hashCode()", "-1609471223", "Remember the hash the entry is stored under.", 3.4)
                .resume("Continue to the rename and the lookup.", 0.2)
                .pause("Paused at breakpoint", "Inventory", "stockOf", 33,
                        "Inventory.stockOf:33  <  Warehouse.report:27  <  WarehouseApplication.main:11", 0.6, 4.7,
                        "sku", "Sku", "Sku[code=TEA-01-GREEN]", "stock", "HashMap", "size=1")
                .eval("sku.hashCode()", "1204771956", "The same object now hashes differently.", 2.8)
                .eval("stock.containsKey(sku)", "false", "The map looks in the new bucket and finds nothing.", 2.2)
                .eval("stock.keySet().iterator().next() == sku", "true", "The entry is still there, under the old hash.", 6.3)
                .expand("sku", 3.0, "code", "String", "\"TEA-01-GREEN\"", "name", "String", "\"Green tea\"")
                .resume("Let the report finish.", 0.2)
                .ended(0.4, 1.8)
                .cleanup("Removed own breakpoint Inventory:21", "Removed own breakpoint Inventory:33", "JVM ended: true");
        String analysis = "{\"title\":\"Stock lost: the HashMap key changed after it was stored\","
                + "\"trackedValue\":{\"name\":\"stock.containsKey(sku)\",\"expected\":\"true\",\"actual\":\"false\"},"
                + "\"findings\":[{\"at\":\"Inventory.add:21\",\"text\":\"40 units stored under Sku TEA-01, hash -1609471223.\"},"
                + "{\"at\":\"Inventory.stockOf:33\",\"text\":\"Same Sku object, renamed to TEA-01-GREEN: hash 1204771956, containsKey false, but the entry is still in the map.\"}],"
                + "\"rootCause\":{\"file\":\"Sku.java\",\"lines\":\"18-21\",\"explanation\":\"hashCode() uses the mutable code field; Warehouse.rename changes it while the Sku is a key in the map.\"},"
                + "\"source\":{\"path\":\"src/main/java/org/lfe/stock/Sku.java\",\"from\":14,\"highlightFrom\":18,\"highlightTo\":21,"
                + "\"lines\":" + lines("    public void rename(String newCode) { this.code = newCode; }", "", "    @Override",
                "    public int hashCode() {", "        return Objects.hash(code);", "    }", "", "    // equals() also compares code") + "},"
                + "\"fix\":\"Make Sku immutable (a record), or key the map by an id that never changes; re-insert after a rename.\"}";
        write("core-java-2-mutable-hashmap-key.html", r.inv("smp-key",
                "After renaming TEA-01 to TEA-01-GREEN the warehouse report shows 0 in stock, but we received 40."
                        + " Debug WarehouseApplication with the eclipse-debugger tools and find where the stock goes.",
                "## Root cause\n`Sku.hashCode()` depends on `code`, which `rename` changes while the Sku is a"
                        + " HashMap key. The entry stays in the old bucket; `containsKey` looks in the new one.", analysis));
    }

    // ---- core Java 3: recursion skips the last child (deep stack, repeated steps) --------------------------------
    static void recursion() throws Exception {
        Run r = new Run("2026-11-29T04:20:00Z", "CatalogApplication", "main (index 0)");
        r.cbp("org.lfe.catalog.CategoryTree", 27, "node.name().equals(\"Tea\")", "Pause only in the Tea branch, which is short by 7.", 2.4)
                .app("CatalogApplication", 1.5, 0.2)
                .pause("Paused at breakpoint", "CategoryTree", "count", 27,
                        "CategoryTree.count:27  <  CategoryTree.count:29  <  CatalogApplication.main:14", 1.1, 5.3,
                        "node", "Category", "Category[Tea, items=3, children=3]", "total", "int", "3", "i", "int", "0")
                .expand("node.children", 3.6, "[0]", "Category", "Category[Green, items=12]", "[1]", "Category",
                        "Category[Black, items=15]", "[2]", "Category", "Category[Oolong, items=7]")
                .over("Watch the loop over the children.", 0.2)
                .pause("Paused after step", "CategoryTree", "count", 28,
                        "CategoryTree.count:28  <  CategoryTree.count:29  <  CatalogApplication.main:14", 0.1, 2.9,
                        "node", "Category", "Category[Tea, items=3, children=3]", "total", "int", "15", "i", "int", "1")
                .over("Next child.", 0.2)
                .pause("Paused after step", "CategoryTree", "count", 28,
                        "CategoryTree.count:28  <  CategoryTree.count:29  <  CatalogApplication.main:14", 0.1, 3.3,
                        "node", "Category", "Category[Tea, items=3, children=3]", "total", "int", "30", "i", "int", "2")
                .eval("i < node.children().size() - 1", "false", "The loop stops before the last child (Oolong).", 4.4)
                .over("Leave the loop.", 0.2)
                .pause("Paused after step", "CategoryTree", "count", 31,
                        "CategoryTree.count:31  <  CategoryTree.count:29  <  CatalogApplication.main:14", 0.1, 3.0,
                        "node", "Category", "Category[Tea, items=3, children=3]", "total", "int", "30")
                .out("Back in the parent's call with Tea's total.", 0.2)
                .pause("Paused after step", "CategoryTree", "count", 29,
                        "CategoryTree.count:29  <  CatalogApplication.main:14", 0.1, 4.1,
                        "node", "Category", "Category[Drinks, items=5, children=2]", "total", "int", "35", "i", "int", "0")
                .removeBp("org.lfe.catalog.CategoryTree", 27, 0.3)
                .resume("Let it print the totals.", 0.2)
                .ended(0.5, 1.5)
                .cleanup("JVM ended: true");
        String analysis = "{\"title\":\"Category totals miss the last child at every level\","
                + "\"trackedValue\":{\"name\":\"total\",\"expected\":\"37\",\"actual\":\"30\"},"
                + "\"findings\":[{\"at\":\"CategoryTree.count:27\",\"text\":\"Tea has 3 own items and 3 children: Green 12, Black 15, Oolong 7.\"},"
                + "{\"at\":\"CategoryTree.count:28\",\"text\":\"The loop condition is i < size - 1: Oolong is never counted.\"},"
                + "{\"at\":\"CategoryTree.count:31\",\"text\":\"Tea returns 30 instead of 37.\"}],"
                + "\"rootCause\":{\"file\":\"CategoryTree.java\",\"lines\":\"28\",\"explanation\":\"Off-by-one in the loop bound: size() - 1 skips the last child, at every level of the recursion.\"},"
                + "\"source\":{\"path\":\"src/main/java/org/lfe/catalog/CategoryTree.java\",\"from\":25,\"highlightFrom\":28,\"highlightTo\":28,"
                + "\"lines\":" + lines("    int count(Category node) {", "        int total = node.items();",
                "        for (int i = 0; i < node.children().size() - 1; i++) {", "            total += count(node.children().get(i));",
                "        }", "        return total;", "    }") + "},"
                + "\"fix\":\"Loop to i < node.children().size(), or use a for-each loop.\"}";
        write("core-java-3-recursion-skips-last-child.html", r.inv("smp-tree",
                "The catalog says the Tea category has 30 items, but Green 12 + Black 15 + Oolong 7 plus 3 of its own"
                        + " is 37. Debug CatalogApplication with the eclipse-debugger tools and find where the count goes wrong.",
                "## Root cause\n`CategoryTree.java:28` loops to `size() - 1`, so the last child of every category is"
                        + " skipped by the recursion.", analysis));
    }

    // ---- Spring Boot 1: shipping charged twice (controller, service, pricing, event listener) --------------------
    static void shippingTwice() throws Exception {
        Run r = new Run("2026-11-29T04:30:00Z", "ShopApplication", "http-nio-8080-exec-3 (index 7)");
        r.bp("org.lfe.shop.checkout.CheckoutService", 31, "See the cart total before shipping is added.", 2.2)
                .bp("org.lfe.shop.pricing.PricingService", 44, "Count how often shipping is added.", 2.0)
                .app("ShopApplication", 6.4, 0.5)
                .request("POST", "/checkout", "cart with one book", "{\"cartId\":\"K-77\",\"country\":\"IN\"}", 0.3)
                .pause("Paused at breakpoint", "CheckoutService", "checkout", 31,
                        "CheckoutService.checkout:31  <  CheckoutController.checkout:24  <  (61 more)", 0.9, 5.2,
                        "cart", "Cart", "Cart[id=K-77, items=1]", "subtotal", "BigDecimal", "450.00", "order", "Order", "null")
                .resume("Go on to the shipping fee.", 0.2)
                .pause("Paused at breakpoint", "PricingService", "addShipping", 44,
                        "PricingService.addShipping:44  <  CheckoutService.checkout:33  <  CheckoutController.checkout:24  <  (61 more)",
                        0.2, 3.6, "order", "Order", "Order[id=O-501, total=450.00]", "fee", "BigDecimal", "50.00")
                .resume("Continue; the second hit, if any, shows the double charge.", 0.2)
                .pause("Paused at breakpoint", "PricingService", "addShipping", 44,
                        "PricingService.addShipping:44  <  OrderEvents.onOrderPlaced:19  <  (12 more)  <  CheckoutService.checkout:38",
                        0.3, 6.8, "order", "Order", "Order[id=O-501, total=500.00]", "fee", "BigDecimal", "50.00")
                .eval("order.getShippingAdded()", "true", "The order already has shipping; the listener adds it again.", 4.1)
                .resume("Let the response go out.", 0.2)
                .response(200, "{\"orderId\":\"O-501\",\"total\":550.00}", 2.4)
                .cleanup("Removed own breakpoint CheckoutService:31", "Removed own breakpoint PricingService:44", "JVM ended: true");
        String analysis = "{\"title\":\"Shipping is charged twice: once in checkout, once by the order event listener\","
                + "\"trackedValue\":{\"name\":\"order.total\",\"expected\":\"500.00\",\"actual\":\"550.00\"},"
                + "\"findings\":[{\"at\":\"CheckoutService.checkout:31\",\"text\":\"Subtotal 450.00 for one book, correct.\"},"
                + "{\"at\":\"PricingService.addShipping:44\",\"text\":\"Called twice: from CheckoutService.checkout:33 and again from OrderEvents.onOrderPlaced:19.\"}],"
                + "\"rootCause\":{\"file\":\"OrderEvents.java\",\"lines\":\"17-20\",\"explanation\":\"The @EventListener for OrderPlaced also calls pricing.addShipping, which CheckoutService already did; addShipping does not check shippingAdded.\"},"
                + "\"source\":{\"path\":\"src/main/java/org/lfe/shop/checkout/OrderEvents.java\",\"from\":15,\"highlightFrom\":17,\"highlightTo\":20,"
                + "\"lines\":" + lines("    @EventListener", "    void onOrderPlaced(OrderPlaced event) {",
                "        Order order = event.order();", "        pricing.addShipping(order);   // added for the mobile app",
                "        audit.record(order);", "    }") + "},"
                + "\"fix\":\"Add shipping in one place only (remove it from the listener), and make addShipping idempotent.\"}";
        write("spring-boot-1-shipping-charged-twice.html", r.inv("smp-ship",
                "POST /checkout for one book (450.00) with 50.00 shipping returns total 550.00 instead of 500.00. Start"
                        + " ShopApplication with the eclipse-debugger tools, send that request and find where the extra 50 comes from.",
                "## Root cause\nShipping is added in `CheckoutService.checkout` and again in `OrderEvents.onOrderPlaced`."
                        + " `PricingService.addShipping` does not check whether it was added already.", analysis));
    }

    // ---- Spring Boot 2: cached price ignores the region (second request never reaches the service) ----------------
    static void cachedPrice() throws Exception {
        Run r = new Run("2026-11-29T04:40:00Z", "PriceApplication", "http-nio-8080-exec-1 (index 6)");
        r.bp("org.lfe.price.PriceService", 26, "See the price computed for each region.", 2.5)
                .bp("org.lfe.price.FxService", 18, "See the conversion rate used.", 1.9)
                .app("PriceApplication", 5.8, 0.4)
                .request("GET", "/prices/TEA-01?region=US", "US price", "(none)", 0.2)
                .pause("Paused at breakpoint", "PriceService", "priceFor", 26,
                        "PriceService.priceFor:26  <  PriceService$$SpringCGLIB$$0.priceFor:-1  <  PriceController.get:21  <  (58 more)",
                        0.8, 4.0, "sku", "String", "\"TEA-01\"", "region", "String", "\"US\"", "base", "BigDecimal", "8.00")
                .resume("Into the conversion.", 0.2)
                .pause("Paused at breakpoint", "FxService", "convert", 18,
                        "FxService.convert:18  <  PriceService.priceFor:27  <  PriceController.get:21  <  (58 more)", 0.1, 3.2,
                        "amount", "BigDecimal", "8.00", "currency", "String", "\"USD\"", "rate", "BigDecimal", "1.00")
                .resume("Let the US response go out.", 0.2)
                .response(200, "{\"sku\":\"TEA-01\",\"price\":8.00,\"currency\":\"USD\"}", 2.6)
                .request("GET", "/prices/TEA-01?region=EU", "EU price", "(none)", 0.2)
                .add("STOP", "OK", "Waiting for a breakpoint: none reached yet (program running)", List.of("No stop: TIMEOUT"),
                        10.0, 3.9, "Tool: wait_for_stop", "launchName: PriceApplication", "timeoutSeconds: 10")
                .response(200, "{\"sku\":\"TEA-01\",\"price\":8.00,\"currency\":\"USD\"}", 5.7)
                .cleanup("Removed own breakpoint PriceService:26", "Removed own breakpoint FxService:18", "JVM ended: true");
        String analysis = "{\"title\":\"EU customers get the cached US price\","
                + "\"trackedValue\":{\"name\":\"currency\",\"expected\":\"EUR\",\"actual\":\"USD\"},"
                + "\"findings\":[{\"at\":\"PriceService.priceFor:26\",\"text\":\"The US request computes 8.00 USD; the call goes through the Spring proxy (caching).\"},"
                + "{\"at\":\"FxService.convert:18\",\"text\":\"Rate 1.00 for USD, correct for the US.\"}],"
                + "\"notObserved\":[\"The EU request never reached PriceService.priceFor: no pause in 10 s, and the response is the US one, so it came from the cache.\"],"
                + "\"rootCause\":{\"file\":\"PriceService.java\",\"lines\":\"24\",\"explanation\":\"@Cacheable(key = \\\"#sku\\\") leaves the region out of the cache key, so the first region's price is served to everyone.\"},"
                + "\"source\":{\"path\":\"src/main/java/org/lfe/price/PriceService.java\",\"from\":22,\"highlightFrom\":24,\"highlightTo\":24,"
                + "\"lines\":" + lines("    private final FxService fx;", "", "    @Cacheable(cacheNames = \"prices\", key = \"#sku\")",
                "    public Price priceFor(String sku, String region) {", "        BigDecimal base = catalog.basePrice(sku);",
                "        return fx.convert(base, currencyOf(region));", "    }") + "},"
                + "\"fix\":\"Use key = \\\"#sku + ':' + #region\\\" (or the default key, which includes both parameters).\"}";
        write("spring-boot-2-cache-key-ignores-region.html", r.inv("smp-cache",
                "GET /prices/TEA-01?region=EU returns the price in USD after someone asked for the US price. Start"
                        + " PriceApplication with the eclipse-debugger tools, send the US request and then the EU request, and find out why.",
                "## Root cause\nThe EU request is answered from the cache: `@Cacheable(key = \"#sku\")` on"
                        + " `PriceService.priceFor` ignores the region. The breakpoint in `priceFor` is not hit the second time.", analysis));
    }

    // ---- JUnit 1: renewal date on the 31st (test, service, calendar, step over lines) -----------------------------
    static void renewal() throws Exception {
        Run r = new Run("2026-11-29T04:50:00Z", "SubscriptionServiceTest", "main (index 1)");
        r.bp("org.lfe.billing.SubscriptionService", 22, "See the dates going into the renewal.", 2.3)
                .test("SubscriptionServiceTest", "renewsOnLastDayOfFebruary", 3.1, 0.3)
                .pause("Paused at breakpoint", "SubscriptionService", "renew", 22,
                        "SubscriptionService.renew:22  <  SubscriptionServiceTest.renewsOnLastDayOfFebruary:31  <  (27 more)",
                        0.9, 4.4, "sub", "Subscription", "Subscription[id=S-9, plan=MONTHLY]", "paidUntil", "LocalDate", "2027-01-31")
                .into("Into the calendar rule.", 0.2)
                .pause("Paused after step", "BillingCalendar", "nextRenewal", 15,
                        "BillingCalendar.nextRenewal:15  <  SubscriptionService.renew:23  <  SubscriptionServiceTest.renewsOnLastDayOfFebruary:31",
                        0.1, 3.7, "from", "LocalDate", "2027-01-31", "plan", "Plan", "MONTHLY")
                .over("Compute the next date.", 0.2)
                .pause("Paused after step", "BillingCalendar", "nextRenewal", 16,
                        "BillingCalendar.nextRenewal:16  <  SubscriptionService.renew:23  <  SubscriptionServiceTest.renewsOnLastDayOfFebruary:31",
                        0.1, 4.9, "from", "LocalDate", "2027-01-31", "plan", "Plan", "MONTHLY", "next", "LocalDate", "2027-03-02")
                .eval("from.plusMonths(1)", "2027-02-28", "plusMonths keeps the end of the month.", 3.3)
                .eval("from.plusDays(30)", "2027-03-02", "What the code does: 30 days, which overshoots February.", 2.0)
                .out("Back to the service with the date.", 0.2)
                .pause("Paused after step", "SubscriptionService", "renew", 24,
                        "SubscriptionService.renew:24  <  SubscriptionServiceTest.renewsOnLastDayOfFebruary:31  <  (27 more)",
                        0.1, 2.6, "sub", "Subscription", "Subscription[id=S-9, plan=MONTHLY]", "paidUntil", "LocalDate",
                        "2027-01-31", "next", "LocalDate", "2027-03-02")
                .resume("Let the test finish.", 0.2)
                .ended(0.6, 0.8)
                .junit("Test result: renewsOnLastDayOfFebruary FAILED: expected 2027-02-28, was 2027-03-02",
                        List.of("renewsOnLastDayOfFebruary  FAILED", "expected: <2027-02-28> but was: <2027-03-02>"), 2.2)
                .cleanup("Removed own breakpoint SubscriptionService:22", "JVM ended: true");
        String analysis = "{\"title\":\"Monthly renewal adds 30 days instead of one month\","
                + "\"trackedValue\":{\"name\":\"next\",\"expected\":\"2027-02-28\",\"actual\":\"2027-03-02\"},"
                + "\"findings\":[{\"at\":\"SubscriptionService.renew:22\",\"text\":\"Paid until 31 Jan 2027, monthly plan.\"},"
                + "{\"at\":\"BillingCalendar.nextRenewal:16\",\"text\":\"next = 2027-03-02 from plusDays(30); plusMonths(1) gives 2027-02-28.\"}],"
                + "\"rootCause\":{\"file\":\"BillingCalendar.java\",\"lines\":\"16\",\"explanation\":\"A month is taken as 30 days; from the 31st of January that lands in March.\"},"
                + "\"source\":{\"path\":\"src/main/java/org/lfe/billing/BillingCalendar.java\",\"from\":13,\"highlightFrom\":16,\"highlightTo\":16,"
                + "\"lines\":" + lines("    LocalDate nextRenewal(LocalDate from, Plan plan) {", "        return switch (plan) {",
                "            case MONTHLY -> from.plusDays(30);", "            case YEARLY -> from.plusYears(1);", "        };", "    }") + "},"
                + "\"fix\":\"Use from.plusMonths(1) for MONTHLY.\"}";
        write("junit-1-renewal-date-end-of-month.html", r.inv("smp-renew",
                "SubscriptionServiceTest.renewsOnLastDayOfFebruary fails: expected 2027-02-28 but was 2027-03-02. Debug"
                        + " the test with the eclipse-debugger tools and find where the date goes wrong.",
                "## Root cause\n`BillingCalendar.nextRenewal` adds 30 days for a monthly plan. From 31 January that is"
                        + " 2 March. `plusMonths(1)` gives 28 February.", analysis));
    }

    // ---- JUnit 2: top sellers in the wrong order (HashMap loses the sorted order) ---------------------------------
    static void topSellers() throws Exception {
        Run r = new Run("2026-11-29T05:00:00Z", "SalesReportTest", "main (index 1)");
        r.bp("org.lfe.sales.SalesAggregator", 19, "See the totals per product after aggregation.", 2.0)
                .bp("org.lfe.sales.SalesReport", 27, "See the list right before it is cut to three.", 1.8)
                .test("SalesReportTest", "topThreeBySales", 2.9, 0.3)
                .pause("Paused at breakpoint", "SalesAggregator", "totals", 19,
                        "SalesAggregator.totals:19  <  SalesReport.topThree:25  <  SalesReportTest.topThreeBySales:40",
                        0.8, 4.6, "sales", "List", "size=9", "totals", "HashMap", "{Chai=310, Mocha=290, Latte=420, Espresso=505}")
                .eval("new ArrayList<>(totals.keySet())", "[Chai, Mocha, Latte, Espresso]", "A HashMap has no order: not by sales.", 3.8)
                .resume("Go on to the cut.", 0.2)
                .pause("Paused at breakpoint", "SalesReport", "topThree", 27,
                        "SalesReport.topThree:27  <  SalesReportTest.topThreeBySales:40", 0.1, 5.5,
                        "sorted", "LinkedHashMap", "{Espresso=505, Latte=420, Chai=310, Mocha=290}", "result", "HashMap",
                        "{Chai=310, Latte=420, Espresso=505}")
                .eval("sorted.getClass().getSimpleName() + \" -> \" + result.getClass().getSimpleName()", "LinkedHashMap -> HashMap",
                        "The sorted map is copied into a HashMap, which drops the order.", 4.2)
                .resume("Let the assertion run.", 0.2)
                .ended(0.5, 0.7)
                .junit("Test result: topThreeBySales FAILED: expected [Espresso, Latte, Chai], was [Chai, Latte, Espresso]",
                        List.of("topThreeBySales  FAILED", "expected: <[Espresso, Latte, Chai]> but was: <[Chai, Latte, Espresso]>"), 2.0)
                .cleanup("Removed own breakpoint SalesAggregator:19", "Removed own breakpoint SalesReport:27", "JVM ended: true");
        String analysis = "{\"title\":\"Top three are right but in hash order, not by sales\","
                + "\"trackedValue\":{\"name\":\"result\",\"expected\":\"{Espresso=505, Latte=420, Chai=310}\",\"actual\":\"{Chai=310, Latte=420, Espresso=505}\"},"
                + "\"findings\":[{\"at\":\"SalesAggregator.totals:19\",\"text\":\"Totals are right; the map order is arbitrary, as expected for a HashMap.\"},"
                + "{\"at\":\"SalesReport.topThree:27\",\"text\":\"sorted is in the right order; result is a HashMap copy and has lost it.\"}],"
                + "\"rootCause\":{\"file\":\"SalesReport.java\",\"lines\":\"26\",\"explanation\":\"Collectors.toMap without a map supplier collects into a HashMap, which does not keep the sorted order.\"},"
                + "\"source\":{\"path\":\"src/main/java/org/lfe/sales/SalesReport.java\",\"from\":23,\"highlightFrom\":26,\"highlightTo\":26,"
                + "\"lines\":" + lines("    Map<String, Integer> topThree(List<Sale> sales) {", "        var sorted = sortByValueDesc(aggregator.totals(sales));",
                "        var result = sorted.entrySet().stream().limit(3).collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));",
                "        return result;", "    }") + "},"
                + "\"fix\":\"Collect with toMap(k, v, (a, b) -> a, LinkedHashMap::new), or return a List<Map.Entry>.\"}";
        write("junit-2-top-sellers-order-lost.html", r.inv("smp-top",
                "SalesReportTest.topThreeBySales fails: expected [Espresso, Latte, Chai] but was [Chai, Latte, Espresso]."
                        + " Debug the test with the eclipse-debugger tools and find where the order is lost.",
                "## Root cause\n`SalesReport.java:26` collects the sorted entries with `Collectors.toMap`, which makes a"
                        + " `HashMap` and drops the order. Use `LinkedHashMap::new` as the map supplier.", analysis));
    }
}
