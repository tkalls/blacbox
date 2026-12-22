// Registers the caretaker with the TV. The work is in caretaker.mjs; this file is the part webOS insists on.
var Service = require('webos-service'), path = require('path');
var ID = 'com.blacbox.familyhome.service';
process.env.BLACBOX_HOME = path.join(__dirname, 'config');
var service = new Service(ID);
// Opens an app over the TV's internal line, which needs no network.
function launch(id, params) {
  return new Promise(function (ok, no) {
    setTimeout(no, 3000, new Error('no answer in 3 s'));
    service.call('luna://com.webos.applicationManager/launch', params ? { id: id, params: params } : { id: id }, function (m) { if (m.payload.returnValue) ok(); else no(new Error(m.payload.errorText || 'refused')); });
  });
}
var caretaker = import('./src/caretaker.mjs').then(function (m) { return m.start({ dir: __dirname, launch: launch }); });

// Held for as long as the program lives; without it webOS stops a service after a few idle seconds. After a power cut the
// next opening of Family Home starts it again: the TV's scheduler accepts a wake-up call but never makes it (2026-12-22).
service.activityManager.create('stay', function () {});

['picture', 'airplay', 'screenOff', 'resting', 'renew', 'health'].forEach(function (name) {
  service.register(name, function (message) {
    var args = Object.assign({}, message.payload);
    delete args.$activity;
    caretaker.then(function (c) { return c[name](args); })
      .then(function (r) { message.respond(Object.assign({ returnValue: true }, r)); })
      .catch(function (e) { message.respond({ returnValue: false, errorText: e.message }); });
  });
});
