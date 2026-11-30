package com.certiflow;

import javafx.scene.control.*;
import javafx.scene.layout.VBox;

public class LoginView {
    private final VBox view;
    public LoginView() { this(""); }
    public LoginView(String ignoredRole, String initialEmail) { this(initialEmail); }
    public LoginView(String initialEmail) { this(initialEmail, false); }
    public LoginView(String initialEmail, boolean restoreOnOpen) {
        VBox content = new VBox(16);
        content.setMinWidth(0);
        TextField email = AccountView.input("Email address", "login-email");
        email.setText(initialEmail == null ? "" : initialEmail.trim());
        PasswordField password = AccountView.password("Password", "login-password");
        Label feedback = AccountView.feedback("login-error");
        CheckBox remember = new CheckBox("Keep me signed in on this device");
        remember.setId("remember-device");
        remember.setSelected(App.data().supportsSavedSession());
        remember.setDisable(!App.data().supportsSavedSession());
        Button login = AccountView.action("Sign in", "login-submit");
        login.setDefaultButton(true);
        Runnable submit = () -> {
            String address=email.getText(), secret=password.getText();
            try { AppData.email(address); if (secret.isEmpty()) throw new IllegalArgumentException("Enter your password."); }
            catch (IllegalArgumentException error) { Ui.feedback(feedback,error.getMessage(),false); return; }
            Ui.feedback(feedback,"Signing in…",true);
            boolean saveOnDevice = remember.isSelected();
            Background.run(content, () -> App.data().authenticate(address,secret,saveOnDevice), account -> {
                password.clear();
                if (account.isPresent()) App.completeLogin(account.get());
                else Ui.feedback(feedback,"Sign-in could not be completed. Check your email and password, then try again.",false);
            }, error -> { password.clear(); Ui.feedback(feedback,error.getMessage(),false); });
        };
        login.setOnAction(event -> submit.run()); password.setOnAction(event -> submit.run());
        Hyperlink register = new Hyperlink("Create an account");
        register.setId("open-registration"); register.setOnAction(event -> App.showAccountView("register","",email.getText()));
        Hyperlink verify = new Hyperlink("Verify email / resend code");
        verify.setId("open-verification"); verify.setOnAction(event -> App.showAccountView("verify","",email.getText()));
        Hyperlink recover = new Hyperlink("Forgot password?");
        recover.setId("open-recovery"); recover.setOnAction(event -> App.showAccountView("recover","",email.getText()));
        Button restore = AccountView.action("Continue saved sign-in", "restore-session");
        restore.setVisible(App.data().hasSavedSession()); restore.setManaged(restore.isVisible());
        Runnable resume = () -> {
            Ui.feedback(feedback,"Restoring your saved sign-in…",true);
            Background.run(content, () -> App.data().restoreSession(), account -> {
                if (account.isPresent()) App.completeLogin(account.get());
                else { restore.setVisible(false); restore.setManaged(false); Ui.feedback(feedback,"Your saved sign-in has ended. Sign in below to continue.",false); }
            }, error -> Ui.feedback(feedback,error.getMessage(),false));
        };
        restore.setOnAction(event -> resume.run());
        content.getChildren().addAll(AuthLayout.label("Welcome back","auth-form-title"),
            AuthLayout.label("Sign in with your email. Your account opens the right workspace automatically.","auth-form-subtitle"),
            AccountView.field("Email",email),AccountView.field("Password",password),remember,
            AuthLayout.label(App.data().supportsSavedSession() ? "Your password is never saved. Sign out to forget this device." : "Saved sign-in is unavailable on this platform; this session stays in memory.","auth-form-subtitle"),
            feedback,restore,login,register,verify,recover);
        if (!App.data().configured()) { login.setDisable(true); register.setDisable(true); verify.setDisable(true); recover.setDisable(true);
            Ui.feedback(feedback,"The database connection has not been configured yet.",false); }
        view = AuthLayout.create(content);
        if (restoreOnOpen && App.data().hasSavedSession()) javafx.application.Platform.runLater(resume);
    }
    public VBox getView() { return view; }
}
