package com.certiflow;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;

class StudentFiltersTest {
    private static AppData.User student(String cgpa) {
        return new AppData.User(
                TestBackend.ID,
                "",
                "Student",
                AppData.Role.STUDENT,
                "Computer Science",
                "",
                "",
                "",
                "Java, research",
                "BTech",
                "",
                true,
                StudentFilters.parseCgpa(cgpa),
                2027,
                true);
    }

    @Test
    void academicFiltersComposeWithStrictLowerAndInclusiveUpperBounds() {
        StudentFilters filters =
                new StudentFilters(
                        new BigDecimal("9"),
                        new BigDecimal("9.50"),
                        "COMPUTER",
                        "tech",
                        "java",
                        2027,
                        true,
                        true,
                        "cgpa_desc");
        assertTrue(filters.matches(student("9.01"), true));
        assertTrue(filters.matches(student("9.50"), true));
        assertFalse(filters.matches(student("9.00"), true));
        assertFalse(filters.matches(student("9.51"), true));
        assertFalse(filters.matches(student(""), true));
        assertFalse(filters.matches(student("9.40"), false));
        assertTrue(StudentFilters.NONE.matches(student(""), false));
    }

    @Test
    void inputAcceptsOptionalValuesAndRejectsImpossibleRanges() {
        assertNull(StudentFilters.parseCgpa(" "));
        assertNull(StudentFilters.parseYear(""));
        assertEquals(new BigDecimal("10.00"), StudentFilters.parseCgpa("10.00"));
        for (String invalid : new String[] {"9.001", "10.1", "-0.1", "Excellent"}) {
            assertThrows(IllegalArgumentException.class, () -> StudentFilters.parseCgpa(invalid));
        }
        assertThrows(IllegalArgumentException.class, () -> StudentFilters.parseYear("2027.5"));
        assertThrows(
                IllegalArgumentException.class,
                () ->
                        new StudentFilters(
                                BigDecimal.TEN,
                                BigDecimal.ONE,
                                "",
                                "",
                                "",
                                null,
                                false,
                                false,
                                "name"));
    }
}
