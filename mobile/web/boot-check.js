/* Give older Android WebViews a useful message if they cannot load the app module. */
setTimeout(function () {
  var app = document.getElementById('app');
  if (app && app.children.length === 0) {
    var panel = document.createElement('section');
    panel.className = 'card';
    var heading = document.createElement('h1');
    heading.textContent = 'Update Android System WebView';
    var message = document.createElement('p');
    message.textContent = 'Certiflow needs an up-to-date Android System WebView or Google Chrome. Update them in Google Play, then close and reopen Certiflow.';
    panel.appendChild(heading);
    panel.appendChild(message);
    app.appendChild(panel);
  }
}, 8000);
