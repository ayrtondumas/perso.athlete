from unittest.mock import Mock

import pytest

from athlete.parameters import Parameters, Vault


@pytest.fixture
def ssm():
    ssm = Mock()
    ssm.get_parameter.return_value = {"Parameter": {"Value": " value\n"}}
    return ssm


@pytest.fixture
def timer():
    return Mock(return_value=100.0)


@pytest.fixture
def parameters(ssm, timer):
    return Parameters(ssm, ttl_seconds=300, clock=timer)


def test_reads_the_full_name_once_while_cached(parameters, ssm):
    # given
    parameters("/clients/google/client_id")

    # when
    value = parameters("/clients/google/client_id")

    # then
    assert value == "value"
    ssm.get_parameter.assert_called_once_with(Name="/clients/google/client_id", WithDecryption=True)


def test_reads_again_after_the_cache_expires(parameters, ssm, timer):
    # given
    parameters("/athlete/session-secret")
    timer.return_value = 401.0

    # when
    parameters("/athlete/session-secret")

    # then
    assert ssm.get_parameter.call_count == 2


@pytest.fixture
def vault(ssm):
    ssm.exceptions.ParameterNotFound = KeyError
    return Vault(ssm)


def test_a_user_secret_is_saved_encrypted_under_its_owner(vault, ssm):
    # given
    user_id = "google:1"

    # when
    vault.save(user_id, "garmin", "key")

    # then
    ssm.put_parameter.assert_called_once_with(
        Name="/athlete/users/google-1/garmin", Value="key", Type="SecureString", Overwrite=True
    )


def test_deleting_a_missing_user_secret_is_fine(vault, ssm):
    # given
    ssm.delete_parameter.side_effect = KeyError

    # when
    vault.delete("google:1", "garmin")

    # then
    ssm.delete_parameter.assert_called_once_with(Name="/athlete/users/google-1/garmin")
