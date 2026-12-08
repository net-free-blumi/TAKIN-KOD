package com.blumi.nahagim;

import java.util.regex.Pattern;

/** Turns group shorthand into words a Hebrew voice can read. Plain Java, so it can be tested on a PC. */
final class SpeechText {
    /** About ten seconds of speech. */
    static final int MAX_SPOKEN = 120;
    /** About five seconds, when the route is not known. */
    static final int MAX_BRIEF = 70;
    private static final Pattern NUMBER = Pattern.compile("[0-9]+([:.,/-][0-9]+)*");
    private static final String START = "(?<![א-ת0-9])";
    private static final String END = "(?![א-ת0-9])";

    private static final Pattern LINK = Pattern.compile("(https?://|www\\.|wa\\.me/)\\S+");
    // Longest form first. Reading a phone number aloud is noise
    private static final Pattern PHONE =
            Pattern.compile("(?<![0-9])(\\+?972[ -]?|0)[2-9]([ -]?[0-9]){7,8}(?![0-9])");
    private static final Pattern SHEKELS = Pattern.compile("([0-9]+)\\s*(ש[\"'״”]?ח|₪|ש)" + END);
    private static final Pattern SHEKEL_FIRST = Pattern.compile("₪\\s*([0-9]+)");

    private static final String[][] WORDS = {
        {START + "([למבו]?)ב[\"״']?ב" + END, "$1בני ברק"},
        {START + "([למו]?)ת[\"״']?א" + END + "(?!\\s+מטען)", "$1תל אביב"},
        {START + "([למו]?)פ[\"״']ת" + END, "$1פתח תקווה"},
        {"(?<!בת[ -])" + START + "(ל?)י[\"״']?ם" + END + "(?!\\s+המלח)", "$1ירושלים"},
        {"(?<!בית )" + START + "([למבו]?)שמש" + END, "$1בית שמש"},
        {START + "([למבו]?)מו[\"״']?ע" + END, "$1מודיעין עילית"},
        {START + "([למבו]?)נתב[\"״']?ג" + END, "$1נמל התעופה"},
        {START + "([0-9]+)\\s*דק[׳']?" + END, "$1 דקות"},
    };

    private SpeechText() {}

    static String clean(String raw) {
        if (raw == null) return "";
        String text = LINK.matcher(raw).replaceAll(" ");
        text = PHONE.matcher(text).replaceAll(" ");
        text = SHEKEL_FIRST.matcher(text).replaceAll("$1 שקלים");
        text = SHEKELS.matcher(text).replaceAll("$1 שקלים");
        for (String[] word : WORDS) text = text.replaceAll(word[0], word[1]);
        text = text.replaceAll("[^א-תA-Za-z0-9\\s.,:?!'\"״׳/-]", " ") // emoji, stars, arrows
                .replaceAll("\\s*\\n\\s*", ", ")
                .replaceAll("[ \\t\\r]+", " ")
                .replaceAll(" +([.,])", "$1")
                .replaceAll("^[\\s,.]+|[\\s,]+$", "");
        return text;
    }

    /** Cuts at a word, so a long message never becomes a lecture. */
    static String shorten(String text) {
        return shorten(text, MAX_SPOKEN);
    }

    static String shorten(String text, int max) {
        if (text.length() <= max) return text;
        int cut = text.lastIndexOf(' ', max);
        return text.substring(0, cut > 0 ? cut : max).replaceAll("[\\s,.:-]+$", "");
    }

    /** The server's summary: "פנימי בית שמש", "בית שמש לירושלים". Never more than 8 words. */
    /**
     * The ride from the server in parts ({k, t}), without the parts the driver turned off.
     * Short mode keeps only "פנימי ..." and the route. null = no parts (older server): use spoken as is.
     */
    static String parts(org.json.JSONArray list, java.util.Set<String> skip, boolean detail) {
        if (list == null || list.length() == 0) return null;
        StringBuilder line = new StringBuilder();
        for (int i = 0; i < list.length(); i++) {
            org.json.JSONObject part = list.optJSONObject(i);
            if (part == null) continue;
            String kind = part.optString("k");
            String text = part.optString("t").trim();
            if (text.isEmpty() || skip.contains(kind)) continue;
            if (!detail && !"head".equals(kind) && !"route".equals(kind)) continue;
            if (line.length() > 0) line.append(". ");
            line.append(text);
        }
        return line.length() > 0 ? line.toString() : null;
    }

    static String summary(String spoken, double price) {
        return summary(spoken, price, 8);
    }

    static String summary(String spoken, double price, int maxWords) {
        String[] words = clean(spoken).split("\\s+");
        StringBuilder line = new StringBuilder();
        for (int i = 0; i < words.length && i < maxWords; i++) {
            if (words[i].isEmpty()) continue;
            if (line.length() > 0) line.append(' ');
            line.append(words[i]);
        }
        if (price > 0) line.append(line.length() > 0 ? ". " : "").append(Math.round(price)).append(" שקלים");
        return line.toString();
    }

    /** No numbers at all: phone numbers, codes, times and house numbers are noise. */
    static String withoutNumbers(String text) {
        return NUMBER.matcher(text).replaceAll(" ")
                .replaceAll("שקלים", " ")
                .replaceAll("[ \\t]+", " ")
                .replaceAll("\\s+([,.:])", "$1")
                .replaceAll("([,.:/-]\\s*){2,}", ", ")
                .replaceAll("^[\\s,.:/-]+|[\\s,.:/-]+$", "");
    }

    /** The short form is used only when both ends are known, so a ride is never read with half a route. */
    static String announcement(String text, String from, String to, double price, boolean brief) {
        if (brief) {
            String line = !from.isEmpty() && !to.isEmpty() && !from.equals(to)
                    ? shorten(clean(from) + ", אל " + clean(to))
                    : shorten(withoutNumbers(clean(text)), MAX_BRIEF);
            if (price <= 0) return line;
            return (line.isEmpty() ? "" : line + ". ") + Math.round(price) + " שקלים";
        }
        String full = clean(text);
        String line = shorten(full);
        if (line.equals(full) || price <= 0) return line;
        // The price is often at the end, exactly what the cut removed
        String amount = String.valueOf(Math.round(price));
        boolean said = Pattern.compile("(?<![0-9])" + amount + "(?![0-9])").matcher(line).find();
        return said ? line : line + ". " + amount + " שקלים";
    }
}
