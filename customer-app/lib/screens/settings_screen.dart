import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import '../models/customer.dart';
import '../services/api.dart';
import '../theme.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({
    super.key,
    required this.api,
    required this.account,
    required this.onPaymentHistory,
    required this.onSignOut,
  });

  final GnApi api;
  final CustomerAccount account;
  final VoidCallback onPaymentHistory;
  final VoidCallback onSignOut;

  String get _village {
    if (account.locationLabel.trim().isNotEmpty && !RegExp(r'^-?\d+\.\d+').hasMatch(account.locationLabel)) {
      return account.locationLabel.trim();
    }
    if (RegExp(r'^-?\d{1,2}\.\d+\s*[ ,]\s*-?\d{1,3}\.\d+$').hasMatch(account.address.trim())) {
      return account.locationLabel.trim().isEmpty ? 'Location pin saved' : account.locationLabel.trim();
    }
    return account.address.trim();
  }

  @override
  Widget build(BuildContext context) {
    final days = account.daysLeft().clamp(0, 9999);
    final plan = account.planName.trim().isEmpty
        ? 'No package assigned yet'
        : '${account.planName}${account.planDays > 0 ? ' · ${account.planDays} days' : ''}${account.feeAmount > 0 ? ' · ${CustomerAccount.ec(account.feeAmount)}' : ''}';

    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 32),
        children: [
          const Text('Your account', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
          const SizedBox(height: 12),
          _row('Name', account.name.trim().isEmpty ? 'Not set' : account.name.trim()),
          _row('Phone', account.phone.trim().isEmpty ? 'Not set' : account.phone.trim()),
          _row('Email', account.email.trim().isEmpty ? 'Not set' : account.email.trim()),
          _row('Village / address', _village.isEmpty ? 'Not set' : _village),
          _row('Days left', '$days'),
          _row('Plan', plan),
          const SizedBox(height: 8),
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.receipt_long_outlined, color: GnTheme.cyan),
            title: const Text('Payment history', style: TextStyle(fontWeight: FontWeight.w700)),
            subtitle: const Text('What you paid, in EC dollars', style: TextStyle(color: Colors.white70)),
            trailing: const Icon(Icons.chevron_right),
            onTap: onPaymentHistory,
          ),
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.lock_outline, color: GnTheme.cyan),
            title: const Text('Set or change password', style: TextStyle(fontWeight: FontWeight.w700)),
            subtitle: const Text('Email and password sign-in for this same account', style: TextStyle(color: Colors.white70)),
            trailing: const Icon(Icons.chevron_right),
            onTap: () {
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => PasswordScreen(api: api)),
              );
            },
          ),
          const SizedBox(height: 16),
          OutlinedButton(
            onPressed: onSignOut,
            style: OutlinedButton.styleFrom(padding: const EdgeInsets.symmetric(vertical: 14)),
            child: const Text('Sign out'),
          ),
          const SizedBox(height: 28),
          const Text('About', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          const Text(
            'GlobalNetwork Antigua. Internet packages are billed in EC dollars (XCD).',
            style: TextStyle(color: Colors.white70, height: 1.45, fontSize: 15),
          ),
        ],
      ),
    );
  }

  Widget _row(String label, String value) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: const TextStyle(color: GnTheme.cyan, fontSize: 12, fontWeight: FontWeight.w700, letterSpacing: 0.6)),
          const SizedBox(height: 4),
          Text(value, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600, height: 1.35)),
        ],
      ),
    );
  }
}

class PasswordScreen extends StatefulWidget {
  const PasswordScreen({super.key, required this.api});

  final GnApi api;

  @override
  State<PasswordScreen> createState() => _PasswordScreenState();
}

class _PasswordScreenState extends State<PasswordScreen> {
  final current = TextEditingController();
  final next = TextEditingController();
  final confirm = TextEditingController();
  bool busy = false;
  String? error;
  String? notice;

  @override
  void dispose() {
    current.dispose();
    next.dispose();
    confirm.dispose();
    super.dispose();
  }

  String _friendly(Object e) {
    if (e is FirebaseAuthException) {
      switch (e.code) {
        case 'weak-password':
          return 'Choose a longer password.';
        case 'wrong-password':
        case 'invalid-credential':
          return 'Current password is wrong.';
        case 'requires-recent-login':
          return 'Confirm it is you with Google, or type your current password, then save again.';
        case 'operation-not-allowed':
          return 'Email/password sign-in is not enabled. In Firebase Console open Authentication → Sign-in method → Email/Password → Enable.';
        case 'credential-already-in-use':
        case 'email-already-in-use':
          return 'That email already has a different password account.';
        default:
          return e.message ?? e.code;
      }
    }
    return e.toString().replaceFirst('Exception: ', '');
  }

  Future<void> _save() async {
    if (next.text != confirm.text) {
      setState(() => error = 'The two new password fields do not match.');
      return;
    }
    setState(() {
      busy = true;
      error = null;
      notice = null;
    });
    try {
      final result = await widget.api.setOrChangePassword(
        newPassword: next.text,
        currentPassword: widget.api.hasPasswordProvider ? current.text : null,
      );
      setState(() {
        notice = result == 'set'
            ? 'Password saved. You can sign in with email and password, or with Google. Both open this same account.'
            : 'Password updated. Email, password, and Google still open this same account.';
        current.clear();
        next.clear();
        confirm.clear();
      });
    } catch (e) {
      setState(() => error = _friendly(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final hasPassword = widget.api.hasPasswordProvider;
    return Scaffold(
      appBar: AppBar(title: const Text('Account security')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 32),
        children: [
          Text(
            hasPassword ? 'Change password' : 'Set a password',
            style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 8),
          Text(
            hasPassword
                ? 'This account already has email and password sign-in. Google still works.'
                : 'This account was created with Google, so set a password before signing in with email.',
            style: const TextStyle(color: Colors.white70, height: 1.4),
          ),
          const SizedBox(height: 16),
          if (hasPassword) ...[
            TextField(
              controller: current,
              obscureText: true,
              decoration: const InputDecoration(labelText: 'Current password'),
            ),
            const SizedBox(height: 12),
          ],
          TextField(
            controller: next,
            obscureText: true,
            decoration: InputDecoration(labelText: hasPassword ? 'New password' : 'Password'),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: confirm,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'Confirm password'),
          ),
          if (error != null) ...[
            const SizedBox(height: 12),
            Text(error!, style: const TextStyle(color: Colors.redAccent)),
          ],
          if (notice != null) ...[
            const SizedBox(height: 12),
            Text(notice!, style: const TextStyle(color: Color(0xFF6EE7B7))),
          ],
          const SizedBox(height: 16),
          FilledButton(
            onPressed: busy ? null : _save,
            style: FilledButton.styleFrom(backgroundColor: GnTheme.cyan, foregroundColor: GnTheme.navy),
            child: Text(busy ? 'Saving…' : (hasPassword ? 'Change password' : 'Set password')),
          ),
        ],
      ),
    );
  }
}
