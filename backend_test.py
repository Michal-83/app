import requests
import sys
import json
import base64
from datetime import datetime
import time

class SoundRecorderAPITester:
    def __init__(self, base_url="https://snore-recorder.preview.emergentagent.com"):
        self.base_url = base_url
        self.api_url = f"{base_url}/api"
        self.tests_run = 0
        self.tests_passed = 0
        self.created_recordings = []

    def run_test(self, name, method, endpoint, expected_status, data=None, headers=None):
        """Run a single API test"""
        url = f"{self.api_url}/{endpoint}"
        if headers is None:
            headers = {'Content-Type': 'application/json'}

        self.tests_run += 1
        print(f"\n🔍 Testing {name}...")
        print(f"   URL: {url}")
        
        try:
            if method == 'GET':
                response = requests.get(url, headers=headers, timeout=10)
            elif method == 'POST':
                response = requests.post(url, json=data, headers=headers, timeout=10)
            elif method == 'DELETE':
                response = requests.delete(url, headers=headers, timeout=10)

            success = response.status_code == expected_status
            if success:
                self.tests_passed += 1
                print(f"✅ Passed - Status: {response.status_code}")
                try:
                    response_data = response.json()
                    print(f"   Response: {json.dumps(response_data, indent=2)[:200]}...")
                    return True, response_data
                except:
                    return True, {}
            else:
                print(f"❌ Failed - Expected {expected_status}, got {response.status_code}")
                try:
                    error_data = response.json()
                    print(f"   Error: {error_data}")
                except:
                    print(f"   Error: {response.text}")
                return False, {}

        except Exception as e:
            print(f"❌ Failed - Error: {str(e)}")
            return False, {}

    def test_root_endpoint(self):
        """Test API root endpoint"""
        success, response = self.run_test(
            "API Root",
            "GET",
            "",
            200
        )
        return success

    def test_create_recording(self):
        """Test creating a recording"""
        # Create sample base64 audio data (minimal MP3 header)
        sample_audio = base64.b64encode(b"fake_mp3_data_for_testing").decode()
        
        recording_data = {
            "duration": 5.2,
            "audio_data": sample_audio,
            "session_date": datetime.now().strftime("%Y-%m-%d")
        }
        
        success, response = self.run_test(
            "Create Recording",
            "POST",
            "recordings",
            200,
            data=recording_data
        )
        
        if success and 'id' in response:
            self.created_recordings.append(response['id'])
            print(f"   Created recording ID: {response['id']}")
            return True, response['id']
        return False, None

    def test_get_recordings(self):
        """Test getting all recordings"""
        success, response = self.run_test(
            "Get All Recordings",
            "GET",
            "recordings",
            200
        )
        
        if success:
            print(f"   Found {len(response)} recordings")
        return success

    def test_get_recording_by_id(self, recording_id):
        """Test getting a specific recording"""
        success, response = self.run_test(
            f"Get Recording {recording_id}",
            "GET",
            f"recordings/{recording_id}",
            200
        )
        
        if success:
            print(f"   Recording duration: {response.get('duration')}s")
            print(f"   Has audio data: {'audio_data' in response}")
        return success

    def test_get_nonexistent_recording(self):
        """Test getting a non-existent recording"""
        fake_id = "non-existent-id-12345"
        success, response = self.run_test(
            "Get Non-existent Recording",
            "GET",
            f"recordings/{fake_id}",
            404
        )
        return success

    def test_delete_recording(self, recording_id):
        """Test deleting a recording"""
        success, response = self.run_test(
            f"Delete Recording {recording_id}",
            "DELETE",
            f"recordings/{recording_id}",
            200
        )
        
        if success and recording_id in self.created_recordings:
            self.created_recordings.remove(recording_id)
        return success

    def test_delete_nonexistent_recording(self):
        """Test deleting a non-existent recording"""
        fake_id = "non-existent-id-12345"
        success, response = self.run_test(
            "Delete Non-existent Recording",
            "DELETE",
            f"recordings/{fake_id}",
            404
        )
        return success

    def test_get_stats(self):
        """Test getting statistics"""
        success, response = self.run_test(
            "Get Statistics",
            "GET",
            "stats",
            200
        )
        
        if success:
            print(f"   Found stats for {len(response)} sessions")
            for stat in response[:3]:  # Show first 3 stats
                print(f"   Session {stat.get('session_date')}: {stat.get('recording_count')} recordings, {stat.get('total_duration')}s total")
        return success

    def test_recordings_with_session_filter(self):
        """Test getting recordings filtered by session date"""
        today = datetime.now().strftime("%Y-%m-%d")
        success, response = self.run_test(
            f"Get Recordings for {today}",
            "GET",
            f"recordings?session_date={today}",
            200
        )
        
        if success:
            print(f"   Found {len(response)} recordings for today")
        return success

    def cleanup_test_data(self):
        """Clean up any test recordings created"""
        print(f"\n🧹 Cleaning up {len(self.created_recordings)} test recordings...")
        for recording_id in self.created_recordings.copy():
            self.test_delete_recording(recording_id)

def main():
    print("🎵 Starting Sound Recorder API Tests")
    print("=" * 50)
    
    tester = SoundRecorderAPITester()
    
    # Test sequence
    tests = [
        ("API Root", tester.test_root_endpoint),
        ("Get Initial Recordings", tester.test_get_recordings),
        ("Get Initial Stats", tester.test_get_stats),
        ("Create Recording", lambda: tester.test_create_recording()[0]),
        ("Get Recordings After Create", tester.test_get_recordings),
        ("Get Stats After Create", tester.test_get_stats),
        ("Get Recordings by Session Date", tester.test_recordings_with_session_filter),
        ("Get Non-existent Recording", tester.test_get_nonexistent_recording),
        ("Delete Non-existent Recording", tester.test_delete_nonexistent_recording),
    ]
    
    # Run basic tests
    for test_name, test_func in tests:
        try:
            test_func()
        except Exception as e:
            print(f"❌ {test_name} failed with exception: {str(e)}")
    
    # Test specific recording operations if we created any
    if tester.created_recordings:
        recording_id = tester.created_recordings[0]
        try:
            tester.test_get_recording_by_id(recording_id)
        except Exception as e:
            print(f"❌ Get specific recording failed: {str(e)}")
    
    # Cleanup
    tester.cleanup_test_data()
    
    # Print results
    print("\n" + "=" * 50)
    print(f"📊 Test Results: {tester.tests_passed}/{tester.tests_run} passed")
    
    if tester.tests_passed == tester.tests_run:
        print("🎉 All tests passed!")
        return 0
    else:
        print(f"⚠️  {tester.tests_run - tester.tests_passed} tests failed")
        return 1

if __name__ == "__main__":
    sys.exit(main())