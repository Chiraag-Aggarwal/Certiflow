package com.certiflow;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Shared filter semantics for the public student directory and permitted staff roster. */
public record StudentFilters(
        BigDecimal minimumCgpa,
        BigDecimal maximumCgpa,
        String department,
        String programme,
        String skills,
        Integer graduationYear,
        boolean verifiedOnly,
        boolean sharedWorkOnly,
        String sortBy) {
    public static final StudentFilters NONE =
            new StudentFilters(null, null, "", "", "", null, false, false, "name");

    public StudentFilters {
        minimumCgpa = validateCgpa(minimumCgpa);
        maximumCgpa = validateCgpa(maximumCgpa);
        if (minimumCgpa != null && maximumCgpa != null && minimumCgpa.compareTo(maximumCgpa) >= 0)
            throw new IllegalArgumentException(
                    "The upper CGPA limit must be greater than the 'above' value.");
        department = clean(department, 120);
        programme = clean(programme, 120);
        skills = clean(skills, 300);
        if (graduationYear != null && (graduationYear < 2000 || graduationYear > 2100))
            throw new IllegalArgumentException("Use a graduation year from 2000 to 2100.");
        if (!List.of("name", "cgpa_desc", "cgpa_asc", "recent").contains(sortBy))
            throw new IllegalArgumentException("Choose a supported sort order.");
    }

    public int activeCount() {
        return (minimumCgpa == null ? 0 : 1)
                + (maximumCgpa == null ? 0 : 1)
                + (department.isEmpty() ? 0 : 1)
                + (programme.isEmpty() ? 0 : 1)
                + (skills.isEmpty() ? 0 : 1)
                + (graduationYear == null ? 0 : 1)
                + (verifiedOnly ? 1 : 0)
                + (sharedWorkOnly ? 1 : 0)
                + (sortBy.equals("name") ? 0 : 1);
    }

    Map<String, Object> parameters() {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("minimum_cgpa", minimumCgpa);
        result.put("maximum_cgpa", maximumCgpa);
        result.put("department_filter", department);
        result.put("programme_filter", programme);
        result.put("skill_filter", skills);
        result.put("graduation_year_filter", graduationYear);
        result.put("verified_only", verifiedOnly);
        result.put("has_shared_work", sharedWorkOnly);
        result.put("sort_by", sortBy);
        return result;
    }

    boolean matches(AppData.User user, boolean hasSharedWork) {
        return (minimumCgpa == null
                        || user.cgpa() != null && user.cgpa().compareTo(minimumCgpa) > 0)
                && (maximumCgpa == null
                        || user.cgpa() != null && user.cgpa().compareTo(maximumCgpa) <= 0)
                && contains(user.department(), department)
                && contains(user.programme(), programme)
                && contains(user.skills(), skills)
                && (graduationYear == null || graduationYear.equals(user.graduationYear()))
                && (!verifiedOnly || user.identityVerified())
                && (!sharedWorkOnly || hasSharedWork);
    }

    private static boolean contains(String value, String query) {
        return (value == null ? "" : value)
                .toLowerCase(Locale.ROOT)
                .contains(query.toLowerCase(Locale.ROOT));
    }

    public static BigDecimal parseCgpa(String input) {
        if (input == null || input.isBlank()) return null;
        try {
            return validateCgpa(new BigDecimal(input.trim()));
        } catch (NumberFormatException error) {
            throw new IllegalArgumentException("Use a numeric CGPA from 0 to 10.");
        }
    }

    public static Integer parseYear(String input) {
        if (input == null || input.isBlank()) return null;
        try {
            int value = Integer.parseInt(input.trim());
            if (value < 2000 || value > 2100) throw new NumberFormatException();
            return value;
        } catch (NumberFormatException error) {
            throw new IllegalArgumentException("Use a graduation year from 2000 to 2100.");
        }
    }

    private static BigDecimal validateCgpa(BigDecimal value) {
        if (value != null
                && (value.compareTo(BigDecimal.ZERO) < 0
                        || value.compareTo(BigDecimal.TEN) > 0
                        || value.stripTrailingZeros().scale() > 2))
            throw new IllegalArgumentException(
                    "CGPA must be from 0 to 10, with at most two decimal places.");
        return value;
    }

    private static String clean(String value, int limit) {
        String result = value == null ? "" : value.trim();
        if (result.length() > limit)
            throw new IllegalArgumentException("Keep this filter within " + limit + " characters.");
        return result;
    }
}
