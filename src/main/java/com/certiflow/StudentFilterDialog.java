package com.certiflow;

import javafx.event.ActionEvent;
import javafx.scene.control.*;
import javafx.scene.layout.VBox;

import java.util.List;
import java.util.function.Consumer;

/** A compact filter sheet shared by discovery and the staff's permitted roster. */
final class StudentFilterDialog {
    private StudentFilterDialog() {}

    static void show(
            StudentFilters current, boolean publicDirectory, Consumer<StudentFilters> applied) {
        Dialog<Void> dialog = new Dialog<>();
        dialog.setTitle("Filter students");
        dialog.setResizable(true);
        if (App.window() != null) dialog.initOwner(App.window());
        TextField min = input(current.minimumCgpa(), "For example: 9", "student-filter-min-cgpa");
        TextField max = input(current.maximumCgpa(), "For example: 10", "student-filter-max-cgpa");
        TextField department =
                input(current.department(), "Any department", "student-filter-department");
        TextField programme =
                input(current.programme(), "Any programme", "student-filter-programme");
        TextField skills = input(current.skills(), "For example: Java", "student-filter-skills");
        TextField year =
                input(current.graduationYear(), "For example: 2027", "student-filter-year");
        CheckBox verified = new CheckBox("Institutional identity checked");
        verified.setSelected(current.verifiedOnly());
        verified.setId("student-filter-verified");
        verified.setWrapText(true);
        CheckBox shared = new CheckBox("Has work shared in Certiflow");
        shared.setSelected(current.sharedWorkOnly());
        shared.setId("student-filter-shared");
        shared.setWrapText(true);
        shared.setVisible(publicDirectory);
        shared.setManaged(publicDirectory);
        ComboBox<String> sort = new ComboBox<>();
        sort.getItems().addAll("Name A–Z", "Highest CGPA first", "Lowest CGPA first");
        if (publicDirectory) sort.getItems().add("Newest accounts first");
        int index = List.of("name", "cgpa_desc", "cgpa_asc", "recent").indexOf(current.sortBy());
        sort.getSelectionModel().select(index < sort.getItems().size() ? index : 0);
        sort.setMaxWidth(Double.MAX_VALUE);
        sort.setId("student-filter-sort");
        Label feedback = AccountView.feedback("student-filter-feedback");
        VBox fields =
                new VBox(
                        15,
                        Ui.section(
                                "Find the right people",
                                "Combine criteria to narrow your results."),
                        Ui.grid(
                                2,
                                220,
                                field("CGPA above (0–10)", min),
                                field("CGPA at most (0–10)", max),
                                field("Department contains", department),
                                field("Programme contains", programme),
                                field("Skills contain", skills),
                                field("Graduation year", year)),
                        verified,
                        shared,
                        field("Sort results", sort),
                        Ui.muted(
                                "CGPA is self-reported. Identity checks do not verify marks. Blank"
                                    + " filters include all values; CGPA filters exclude profiles"
                                    + " without a CGPA."),
                        feedback);
        fields.setMinWidth(0);
        fields.getStyleClass().add("student-filter-fields");
        ScrollPane scroll = new ScrollPane(fields);
        scroll.setFitToWidth(true);
        scroll.setHbarPolicy(ScrollPane.ScrollBarPolicy.NEVER);
        scroll.setPrefViewportHeight(
                App.window() == null
                        ? 500
                        : Math.max(220, Math.min(520, App.window().getHeight() - 170)));
        dialog.getDialogPane().setContent(scroll);
        dialog.getDialogPane()
                .setPrefWidth(
                        App.window() == null
                                ? 610
                                : Math.max(280, Math.min(640, App.window().getWidth() - 40)));
        dialog.getDialogPane()
                .getStylesheets()
                .add(App.class.getResource("/style.css").toExternalForm());
        dialog.getDialogPane().getStyleClass().add("app-page");
        UiSettings.decorate(dialog.getDialogPane());
        ButtonType apply = new ButtonType("Apply filters", ButtonBar.ButtonData.OK_DONE);
        ButtonType reset = new ButtonType("Clear filters", ButtonBar.ButtonData.LEFT);
        dialog.getDialogPane().getButtonTypes().addAll(reset, ButtonType.CANCEL, apply);
        dialog.getDialogPane().lookupButton(apply).setId("student-filter-apply");
        dialog.getDialogPane()
                .lookupButton(apply)
                .addEventFilter(
                        ActionEvent.ACTION,
                        event -> {
                            event.consume();
                            try {
                                StudentFilters next =
                                        new StudentFilters(
                                                StudentFilters.parseCgpa(min.getText()),
                                                StudentFilters.parseCgpa(max.getText()),
                                                department.getText(),
                                                programme.getText(),
                                                skills.getText(),
                                                StudentFilters.parseYear(year.getText()),
                                                verified.isSelected(),
                                                publicDirectory && shared.isSelected(),
                                                List.of("name", "cgpa_desc", "cgpa_asc", "recent")
                                                        .get(
                                                                sort.getSelectionModel()
                                                                        .getSelectedIndex()));
                                applied.accept(next);
                                dialog.close();
                            } catch (IllegalArgumentException error) {
                                Ui.feedback(feedback, error.getMessage(), false);
                            }
                        });
        dialog.getDialogPane()
                .lookupButton(reset)
                .addEventFilter(
                        ActionEvent.ACTION,
                        event -> {
                            event.consume();
                            applied.accept(StudentFilters.NONE);
                            dialog.close();
                        });
        dialog.show();
    }

    private static TextField input(Object value, String prompt, String id) {
        TextField input = new TextField(value == null ? "" : value.toString());
        input.setPromptText(prompt);
        input.setId(id);
        input.setMinWidth(0);
        return input;
    }

    private static VBox field(String title, Control input) {
        Label label = Ui.text(title);
        label.setLabelFor(input);
        VBox box = new VBox(7, label, input);
        box.setMinWidth(0);
        return box;
    }
}
