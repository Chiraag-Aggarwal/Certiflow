package com.certiflow;

import javafx.animation.PauseTransition;
import javafx.scene.control.*;
import javafx.scene.layout.*;
import javafx.util.Duration;

import java.util.ArrayList;
import java.util.List;

/** Searches the opt-in server projection; never reads the private student roster. */
final class StudentDiscoveryView {
    private final VBox view = new VBox(18);
    private final TextField search = new TextField();
    private final Button filtersButton = Ui.secondary("Filters", this::openFilters);
    private final Label feedback = AccountView.feedback("student-discovery-feedback");
    private final Label count = Ui.muted("Find students who have chosen to share their profile.");
    private final GridPane cards = Ui.grid(2, 320);
    private int offset, total, generation;
    private final Button previous = Ui.secondary("Previous", () -> load(Math.max(0, offset - 30)));
    private final Button next = Ui.secondary("Next", () -> load(offset + 30));
    private final PauseTransition debounce = new PauseTransition(Duration.millis(350));
    private StudentFilters filters = StudentFilters.NONE;
    private boolean active;

    StudentDiscoveryView() {
        view.setMinWidth(0);
        cards.setMinWidth(0);
        cards.setId("student-discovery-cards");
        search.setPromptText("Search student names, programmes or skills");
        search.setId("student-discovery-search");
        search.setAccessibleText("Search public student profiles");
        search.setMinWidth(0);
        HBox.setHgrow(search, Priority.ALWAYS);
        filtersButton.setId("student-discovery-filters");
        filtersButton.getStyleClass().add("student-filter-button");
        HBox searchRow = new HBox(10, filtersButton, search);
        searchRow.setMinWidth(0);
        Button clear =
                Ui.secondary(
                        "Clear filters",
                        () -> {
                            filters = StudentFilters.NONE;
                            search.clear();
                            load(0);
                        });
        clear.setId("student-discovery-clear");
        Button refresh = Ui.secondary("Refresh results", () -> load(offset));
        refresh.setId("student-discovery-refresh");
        VBox tools =
                Ui.card(
                        PageComponents.section(
                                "discover",
                                "People with potential",
                                "Find students by their real profile details."),
                        searchRow,
                        Ui.actions(clear, refresh),
                        count);
        tools.getStyleClass().add("collection-tools");
        count.setId("student-discovery-count");
        view.getChildren()
                .addAll(
                        tools,
                        Ui.muted(
                                "Only students who enable discovery appear here. CGPA and skills"
                                    + " are self-reported; emails, IDs, private applications and"
                                    + " remarks stay private."),
                        feedback,
                        cards,
                        Ui.actions(previous, next));
        debounce.setOnFinished(event -> load(0));
        search.textProperty()
                .addListener(
                        (observable, before, after) -> {
                            if (active) {
                                generation++;
                                debounce.playFromStart();
                            }
                        });
        previous.setDisable(true);
        next.setDisable(true);
    }

    VBox getView() {
        return view;
    }

    void setActive(boolean value) {
        active = value;
        generation++;
        debounce.stop();
        if (value) load(0);
    }

    private void openFilters() {
        StudentFilterDialog.show(
                filters,
                true,
                value -> {
                    filters = value;
                    load(0);
                });
    }

    private void load(int pageOffset) {
        if (!active || App.data() == null || App.data().currentUser() == null) return;
        int request = ++generation;
        String accountId = App.user().id(), query = search.getText();
        StudentFilters requested = filters;
        filtersButton.setText(
                filters.activeCount() == 0 ? "Filters" : "Filters (" + filters.activeCount() + ")");
        Ui.feedback(feedback, "Finding student profiles…", true);
        Background.run(
                cards,
                () -> App.data().searchStudents(query, requested, pageOffset),
                page -> {
                    if (!fresh(request, accountId)) return;
                    offset = pageOffset;
                    total = page.total();
                    cards.getChildren().clear();
                    for (var student : page.students()) cards.getChildren().add(card(student));
                    if (page.students().isEmpty())
                        cards.getChildren()
                                .add(
                                        WorkspaceCards.empty(
                                                "No matching students",
                                                requested.activeCount() > 0 || !query.isBlank()
                                                        ? "Try clearing a filter or changing your"
                                                              + " search."
                                                        : "Students appear here after they turn on"
                                                              + " discovery in My profile.",
                                                "students"));
                    int start = total == 0 ? 0 : offset + 1;
                    count.setText(
                            "Showing "
                                    + start
                                    + "–"
                                    + (offset + page.students().size())
                                    + " of "
                                    + total
                                    + " students");
                    previous.setDisable(offset == 0);
                    next.setDisable(offset + page.students().size() >= total);
                    Ui.feedback(
                            feedback,
                            "Results use only profiles students have chosen to share.",
                            true);
                },
                error -> {
                    if (fresh(request, accountId)) {
                        cards.getChildren().clear();
                        count.setText("Results unavailable");
                        Ui.feedback(
                                feedback,
                                error.getMessage() + " Use Refresh results to try again.",
                                false);
                        previous.setDisable(true);
                        next.setDisable(true);
                    }
                });
    }

    private boolean fresh(int request, String accountId) {
        return active
                && generation == request
                && App.data() != null
                && App.data().currentUser() != null
                && App.data().currentUser().id().equals(accountId);
    }

    private VBox card(AppData.StudentProfile student) {
        VBox card =
                Ui.card(
                        Ui.title(student.name()),
                        Ui.muted(join(student.department(), student.programme())),
                        Ui.actions(
                                PageComponents.tag(
                                        student.cgpa() == null
                                                ? "CGPA not added"
                                                : "CGPA "
                                                        + student.cgpa()
                                                                .stripTrailingZeros()
                                                                .toPlainString()
                                                        + " / 10",
                                        "tag-warm"),
                                PageComponents.tag(
                                        student.graduationYear() == null
                                                ? "Year not added"
                                                : "Class of " + student.graduationYear(),
                                        "tag-muted")),
                        Ui.muted("CGPA is self-reported"));
        card.getStyleClass().add("publication-card");
        if (student.identityVerified())
            card.getChildren()
                    .add(PageComponents.tag("Institutional identity checked", "tag-good"));
        if (!student.skills().isBlank())
            card.getChildren().add(Ui.text("Skills · " + student.skills()));
        if (!student.bio().isBlank()) card.getChildren().add(Ui.text(student.bio()));
        if (!student.website().isBlank())
            card.getChildren()
                    .add(
                            Ui.secondary(
                                    "Open profile website",
                                    () -> App.openWebLink(student.website())));
        card.getChildren()
                .add(
                        Ui.secondary(
                                "View shared work (" + student.sharedCount() + ")",
                                () -> showWork(student)));
        return card;
    }

    private void showWork(AppData.StudentProfile student) {
        Dialog<Void> dialog = new Dialog<>();
        dialog.setTitle(student.name() + " · shared work");
        dialog.setResizable(true);
        if (App.window() != null) dialog.initOwner(App.window());
        dialog.getDialogPane().getButtonTypes().add(ButtonType.CLOSE);
        VBox publications = new VBox(15);
        publications.setMinWidth(0);
        Label status = Ui.muted("Loading shared work…");
        Button more = Ui.secondary("Load more", () -> {});
        more.setDisable(true);
        VBox content =
                new VBox(
                        15,
                        Ui.section(
                                student.name(),
                                "Only work deliberately shared within Certiflow appears here."),
                        status,
                        publications,
                        more);
        ScrollPane scroll = new ScrollPane(content);
        scroll.setFitToWidth(true);
        scroll.setHbarPolicy(ScrollPane.ScrollBarPolicy.NEVER);
        scroll.setPrefViewportHeight(Math.max(220, Math.min(600, App.window().getHeight() - 170)));
        dialog.getDialogPane().setContent(scroll);
        dialog.getDialogPane()
                .setPrefWidth(Math.max(280, Math.min(650, App.window().getWidth() - 40)));
        dialog.getDialogPane()
                .getStylesheets()
                .add(App.class.getResource("/style.css").toExternalForm());
        dialog.getDialogPane().getStyleClass().add("app-page");
        UiSettings.decorate(dialog.getDialogPane());
        List<PublicSharing.PublishedItem> loaded = new ArrayList<>();
        String account = App.user().id();
        Runnable load =
                () ->
                        Background.run(
                                more,
                                () -> App.data().studentSharedWork(student.id(), loaded.size()),
                                page -> {
                                    if (!dialog.isShowing()
                                            || !active
                                            || view.getScene() == null
                                            || !account.equals(App.user().id())) return;
                                    loaded.addAll(page.shares());
                                    publications
                                            .getChildren()
                                            .setAll(
                                                    loaded.stream()
                                                            .map(
                                                                    item ->
                                                                            CommunityView
                                                                                    .publicationCard(
                                                                                            item,
                                                                                            publications))
                                                            .toList());
                                    status.setText(
                                            loaded.isEmpty()
                                                    ? "No community publications are available."
                                                    : "Showing "
                                                            + loaded.size()
                                                            + " of "
                                                            + page.total()
                                                            + " shared items");
                                    more.setDisable(loaded.size() >= page.total());
                                    more.setText("Load more");
                                },
                                error -> {
                                    if (dialog.isShowing()) {
                                        status.setText(error.getMessage());
                                        more.setText("Try again");
                                        more.setDisable(false);
                                    }
                                });
        more.setOnAction(event -> load.run());
        dialog.show();
        load.run();
    }

    private static String join(String first, String second) {
        return first.isBlank() ? second : second.isBlank() ? first : first + " · " + second;
    }
}
