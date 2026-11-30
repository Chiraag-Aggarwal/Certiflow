package com.certiflow;

import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Locale;
import java.util.Set;
import java.util.function.Supplier;
import javafx.application.Application;
import javafx.application.Platform;
import javafx.scene.Parent;
import javafx.scene.Scene;
import javafx.scene.control.Alert;
import javafx.scene.image.Image;
import javafx.stage.Stage;
import javafx.stage.Screen;

/** Owns the desktop window, account routing and bounded in-session back history. */
public class App extends Application {
    private static App instance;
    private static Stage primaryStage;
    private static AppData data;
    private static AppData.User currentUser;
    private static final java.util.Deque<String> backHistory = new java.util.ArrayDeque<>();
    private static final javafx.beans.property.ReadOnlyBooleanWrapper canReturn = new javafx.beans.property.ReadOnlyBooleanWrapper(false);
    private static String currentRoute;
    private static boolean returning;
    private FileChannel lockChannel;
    private FileLock dataLock;

    @Override public void start(Stage stage) {
        instance = this;
        primaryStage = stage;
        stage.setTitle("Certiflow");
        // Keep the native Windows title bar, resize borders and snap/minimize controls.
        // Full screen is an optional F11 action, never forced during startup.
        stage.setResizable(true);
        stage.setMinWidth(360);
        stage.setMinHeight(420);
        try {
            Path directory = Path.of(System.getProperty("certiflow.data.dir", "data")).toAbsolutePath().normalize();
            Files.createDirectories(directory.getParent());
            // Lock beside the data folder so two app instances cannot race on local preferences.
            lockChannel = FileChannel.open(directory.resolveSibling("." + directory.getFileName() + ".lock"),
                StandardOpenOption.CREATE, StandardOpenOption.WRITE);
            dataLock = lockChannel.tryLock();
            if (dataLock == null) throw new IOException("Certiflow is already running. Please use the existing window.");
            data = new AppData(directory);
            UiSettings.load(directory);
            try (var icon = App.class.getResourceAsStream("/app-icon.png")) {
                if (icon != null) stage.getIcons().add(new Image(icon));
            }
            show(new LoginView("", true).getView());
            stage.setMaximized(true);
            stage.show();
            stage.setFullScreenExitHint("Press Esc to leave full screen. Press F11 to switch back.");
        } catch (Exception ex) {
            Alert alert = new Alert(Alert.AlertType.ERROR);
            alert.setTitle("Certiflow could not start");
            alert.setHeaderText("Your saved data has not been reset.");
            alert.setContentText(ex.getMessage() + "\n\nCheck folder permissions or close the other Certiflow window and try again.");
            alert.showAndWait();
            Platform.exit();
        }
    }
    @Override public void stop() throws IOException {
        if (dataLock != null && dataLock.isValid()) dataLock.release();
        if (lockChannel != null) lockChannel.close();
    }
    public static AppData data() { return data; }
    public static AppData.User user() {
        if (currentUser == null) throw new IllegalStateException("Please log in first.");
        return currentUser;
    }
    public static Stage window() { return primaryStage; }
    // Reuse one Scene: window size, stylesheets and the F11 handler survive page changes.
    private static void show(Parent root) {
        UiSettings.decorate(root);
        if (primaryStage.getScene() == null) {
            var available = Screen.getPrimary().getVisualBounds();
            double width = Math.max(320, Math.min(1240, available.getWidth() - 64));
            double height = Math.max(360, Math.min(800, available.getHeight() - 110));
            Scene scene = new Scene(root, width, height);
            scene.addEventFilter(javafx.scene.input.KeyEvent.KEY_PRESSED, event -> {
                if (event.getCode() == javafx.scene.input.KeyCode.F11) {
                    primaryStage.setFullScreen(!primaryStage.isFullScreen());
                    event.consume();
                }
            });
            scene.getStylesheets().add(App.class.getResource("/style.css").toExternalForm());
            scene.getStylesheets().add(App.class.getResource("/auth.css").toExternalForm());
            scene.getStylesheets().add(App.class.getResource("/chat.css").toExternalForm());
            primaryStage.setScene(scene);
        } else primaryStage.getScene().setRoot(root);
        if (UiSettings.animate()) {
            var fade = new javafx.animation.FadeTransition(javafx.util.Duration.millis(160), root);
            fade.setFromValue(0.75);
            fade.setToValue(1);
            fade.play();
        }
    }
    // The legacy role argument never grants access; authenticate reads the stored server role.
    public static boolean login(AppData.Role role, String username, String password) throws IOException {
        var account = data.authenticate(username, password);
        if (account.isEmpty()) return false;
        completeLogin(account.get());
        return true;
    }
    public static void completeLogin(AppData.User account) {
        currentUser = account;
        resetNavigation();
        showHome();
    }
    public static void logout() {
        currentUser = null;
        String warning = null;
        try { data.forgetSavedSession(); } catch (RuntimeException ex) { warning = ex.getMessage(); }
        Background.execute(() -> { try { data.logout(); } catch (RuntimeException ignored) { /* UI already reported storage failure. */ } });
        showOptionView();
        if (warning != null) Ui.error(warning);
    }
    public static void showOptionView() { currentUser = null; resetNavigation(); show(new LoginView().getView()); }
    public static void showLoginView(String role, String email) { show(new LoginView(email).getView()); }
    public static void showAccountView(String mode, String role) { show(new AccountView(mode, role).getView()); }
    public static void showAccountView(String mode, String role, String email) { show(new AccountView(mode, role, email).getView()); }
    public static void updatedUser(AppData.User user) { currentUser = user; }
    public static void refreshCurrent(javafx.scene.Node busy) {
        Background.run(busy, () -> { data.refresh(); return data.currentUser(); }, account -> {
            if (currentUser == null || account == null) return;
            if (currentUser.role() != account.role()) { currentUser = account; resetNavigation(); showHome(); return; }
            currentUser = account;
            String route = currentRoute;
            if (route == null) { showHome(); return; }
            backHistory.push(route); goBack();
        }, error -> Ui.error(error.getMessage()));
    }
    /** Select the workspace from the authenticated profile, not a login-page choice. */
    public static void showHome() {
        if (currentUser == null) showOptionView();
        else if (currentUser.role() == AppData.Role.STUDENT) showStudentDashboard();
        else if (currentUser.role() == AppData.Role.VIEWER) showViewerHome();
        else if (currentUser.role().isStaff()) showTeacherHome();
    }
    private static void student(String route, Supplier<Parent> view) {
        if (currentUser == null) { showOptionView(); return; }
        if (currentUser.role() != AppData.Role.STUDENT) { Ui.error("This page is for students."); return; }
        navigate(route, view);
    }
    private static void staff(String route, Supplier<Parent> view) {
        if (currentUser == null) { showOptionView(); return; }
        if (!currentUser.role().isStaff()) { Ui.error("This page is for teachers and administrators."); return; }
        navigate(route, view);
    }
    public static void showStudentDashboard() { student("student-home", () -> new StudentDashboardView().getView()); }
    public static void showStudentNoc() { student("student-noc", () -> new StudentNocView().getView()); }
    public static void showStudentPortfolio() { student("student-portfolio", () -> new StudentPortfolioView().getView()); }
    public static void showStudentProfile() { student("student-profile", () -> new TeacherProfileView().getView()); }
    private static void viewer(String route, Supplier<Parent> view) {
        if (currentUser == null) { showOptionView(); return; }
        if (currentUser.role() != AppData.Role.VIEWER) { Ui.error("This page is for recruiters and viewers."); return; }
        navigate(route, view);
    }
    public static void showViewerHome() { viewer("viewer-home", () -> new CommunityView(true).getView()); }
    public static void showViewerProfile() { viewer("viewer-profile", () -> new TeacherProfileView().getView()); }
    public static void showOwnProfile() {
        if (currentUser == null) { showOptionView(); return; }
        switch (currentUser.role()) {
            case STUDENT -> showStudentProfile();
            case VIEWER -> showViewerProfile();
            case TEACHER, ADMIN -> showTeacherProfile();
        }
    }
    public static void showTeacherHome() { staff("staff-home", () -> new TeacherHomeView().getView()); }
    public static void showTeacherDashboard() { staff("staff-requests", () -> new TeacherDashboardView().getView()); }
    public static void showTeacherHistory() { staff("staff-history", () -> new TeacherHistoryView().getView()); }
    public static void showTeacherStudentList() { staff("staff-students", () -> new TeacherStudentListView().getView()); }
    public static void showTeacherReportExport() { staff("staff-reports", () -> new TeacherReportExportView().getView()); }
    public static void showTeacherProfile() { staff("staff-profile", () -> new TeacherProfileView().getView()); }
    public static void showSharedPortfolios() { staff("staff-portfolios", () -> new StaffPortfolioView().getView()); }
    public static void showMessages() {
        showMessages(null);
    }
    public static void showCommunity() {
        if (currentUser == null) { showOptionView(); return; }
        navigate("community", () -> new CommunityView().getView());
    }
    public static void showMessages(String contactId) {
        if (currentUser == null) { showOptionView(); return; }
        navigate("messages", () -> new MessagesView(contactId).getView());
    }
    public static void showAccountManagement() {
        if (currentUser == null) { showOptionView(); return; }
        if (currentUser.role() != AppData.Role.ADMIN) { Ui.error("Only an administrator can manage account access."); return; }
        navigate("accounts", () -> new AccountManagementView().getView());
    }

    public static javafx.beans.property.ReadOnlyBooleanProperty canReturnProperty() { return canReturn.getReadOnlyProperty(); }

    private static void resetNavigation() {
        backHistory.clear();
        currentRoute = null;
        returning = false;
        canReturn.set(false);
    }

    // Store route names rather than entire views, avoiding retained forms and stale account data.
    private static void navigate(String route, Supplier<Parent> view) {
        if (!returning && currentRoute != null && !route.equals(currentRoute)) {
            backHistory.push(currentRoute);
            if (backHistory.size() > 30) backHistory.removeLast();
        }
        currentRoute = route;
        canReturn.set(!backHistory.isEmpty());
        show(view.get());
    }

    public static void goBack() {
        if (currentUser == null || backHistory.isEmpty()) return;
        String route = backHistory.pop();
        returning = true;
        try {
            switch (route) {
                case "student-home" -> showStudentDashboard();
                case "student-noc" -> showStudentNoc();
                case "student-portfolio" -> showStudentPortfolio();
                case "student-profile" -> showStudentProfile();
                case "viewer-home" -> showViewerHome();
                case "viewer-profile" -> showViewerProfile();
                case "staff-home" -> showTeacherHome();
                case "staff-requests" -> showTeacherDashboard();
                case "staff-history" -> showTeacherHistory();
                case "staff-students" -> showTeacherStudentList();
                case "staff-reports" -> showTeacherReportExport();
                case "staff-profile" -> showTeacherProfile();
                case "staff-portfolios" -> showSharedPortfolios();
                case "messages" -> showMessages();
                case "community" -> showCommunity();
                case "accounts" -> showAccountManagement();
                default -> showHome();
            }
        } finally {
            returning = false;
            canReturn.set(!backHistory.isEmpty());
        }
    }

    public static void openWebLink(String address) {
        try { String url = AppData.webLink(address); if (!url.isEmpty()) instance.getHostServices().showDocument(url); }
        catch (Exception ex) { Ui.error(ex.getMessage()); }
    }
    public static void openFile(Path path) {
        try {
            if (!Files.isRegularFile(path)) throw new IOException("The saved document could not be found.");
            String name = path.getFileName().toString().toLowerCase(Locale.ROOT);
            int dot = name.lastIndexOf('.');
            if (dot < 0 || !Set.of("pdf", "png", "jpg", "jpeg", "gif", "webp", "txt", "csv").contains(name.substring(dot + 1)))
                throw new IOException("This file type cannot be opened from Certiflow.");
            instance.getHostServices().showDocument(path.toUri().toString());
        } catch (Exception ex) { Ui.error(ex.getMessage()); }
    }
    public static void main(String[] args) { launch(args); }
}
